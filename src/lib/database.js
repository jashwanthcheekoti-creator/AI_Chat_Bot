import { supabase } from './supabase'

const CONVERSATIONS_TABLE = 'Conversations'
const MESSAGES_TABLE = 'Messages'

function toNumericId(id) {
  const numeric = Number(id)
  return Number.isInteger(numeric) && numeric > 0 ? numeric : null
}

/**
 * Load all conversations owned by the authenticated user along with
 * their ordered messages. Enforces user scoping alongside Postgres RLS.
 */
export async function fetchUserConversations(userId, options = {}) {
  const { data: conversationRows, error: convError } = await supabase
    .from(CONVERSATIONS_TABLE)
    .select('id, created_at, title, user_id')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })

  if (convError) {
    throw new Error(convError.message || 'Failed to load conversations.')
  }

  if (!conversationRows || conversationRows.length === 0) {
    return []
  }

  const conversationIds = conversationRows.map((row) => row.id)

  const { data: messageRows, error: msgError } = await supabase
    .from(MESSAGES_TABLE)
    .select('id, created_at, role, content, conversation_id')
    .in('conversation_id', conversationIds)
    .order('created_at', { ascending: true })

  if (msgError) {
    throw new Error(msgError.message || 'Failed to load messages.')
  }

  const messagesByConv = new Map()
  const messageIds = (messageRows ?? []).map((m) => m.id).filter(Boolean)
  const mediaByMessageId = new Map()

  if (messageIds.length > 0) {
    const { data: linkRows, error: mediaError } = await supabase
      .from('message_media')
      .select('message_id, media_id, sort_order, media_assets(id, filename, mime_type, size_bytes, width, height, status)')
      .in('message_id', messageIds)
      .order('sort_order', { ascending: true })

    if (mediaError) {
      // Do not block conversation loading on media lookup failure, and never expose raw DB internals.
      console.warn('Unable to load message media associations.')
      if (typeof options.onMediaError === 'function') {
        options.onMediaError('Unable to load attached images for some messages.')
      }
    } else {
      for (const row of linkRows ?? []) {
        const asset = row.media_assets
        if (!asset?.id) continue
        const mKey = String(row.message_id)
        if (!mediaByMessageId.has(mKey)) {
          mediaByMessageId.set(mKey, [])
        }
        mediaByMessageId.get(mKey).push({
          id: asset.id,
          filename: asset.filename,
          mime_type: asset.mime_type,
          size_bytes: asset.size_bytes,
          width: asset.width,
          height: asset.height,
          status: asset.status,
        })
      }
    }
  }

  for (const msg of messageRows ?? []) {
    if (msg.role !== 'user' && msg.role !== 'assistant') continue
    if (typeof msg.content !== 'string') continue
    const key = String(msg.conversation_id)
    if (!messagesByConv.has(key)) {
      messagesByConv.set(key, [])
    }
    const attachedMedia = mediaByMessageId.get(String(msg.id))
    messagesByConv.get(key).push({
      id: msg.id,
      role: msg.role,
      content: msg.content,
      createdAt: msg.created_at || null,
      ...(attachedMedia && attachedMedia.length > 0 ? { media: attachedMedia } : {}),
    })
  }

  return conversationRows.map((row) => ({
    id: String(row.id),
    title: row.title || 'New Conversation',
    createdAt: row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    messages: messagesByConv.get(String(row.id)) ?? [],
  }))
}

/**
 * Create a new conversation owned by userId.
 */
export async function createConversation(userId, title) {
  const { data, error } = await supabase
    .from(CONVERSATIONS_TABLE)
    .insert({
      title,
      user_id: userId,
    })
    .select('id, created_at, title, user_id')
    .single()

  if (error || !data) {
    throw new Error(error?.message || 'Failed to create conversation.')
  }

  return {
    id: String(data.id),
    title: data.title,
    createdAt: data.created_at ? new Date(data.created_at).getTime() : Date.now(),
  }
}

/**
 * Rename an existing conversation owned by userId.
 */
export async function renameConversation(userId, conversationId, title) {
  const numericId = toNumericId(conversationId)
  if (numericId === null) return

  const { data, error } = await supabase
    .from(CONVERSATIONS_TABLE)
    .update({ title })
    .eq('id', numericId)
    .eq('user_id', userId)
    .select('id')

  if (error) {
    throw new Error(error.message || 'Failed to rename conversation.')
  }

  if (!data || data.length === 0) {
    throw new Error('Conversation not found or permission denied.')
  }
}

/**
 * Delete a conversation owned by userId and its messages.
 */
export async function deleteConversation(userId, conversationId) {
  const numericId = toNumericId(conversationId)
  if (numericId === null) return

  const { error: msgError } = await supabase
    .from(MESSAGES_TABLE)
    .delete()
    .eq('conversation_id', numericId)

  if (msgError) {
    throw new Error(msgError.message || 'Failed to delete conversation messages.')
  }

  const { data, error: convError } = await supabase
    .from(CONVERSATIONS_TABLE)
    .delete()
    .eq('id', numericId)
    .eq('user_id', userId)
    .select('id')

  if (convError) {
    throw new Error(convError.message || 'Failed to delete conversation.')
  }

  if (!data || data.length === 0) {
    throw new Error('Conversation not found or permission denied.')
  }
}

const NON_RETRYABLE_DB_CODES = new Set(['42501', '23503', '22P02', '23514'])

/**
 * Persist ordered, idempotent message_media associations linking a user message
 * to owned media_assets with bounded retry on transient failures.
 */
export async function linkMessageMedia(userId, messageId, mediaIds, options = {}) {
  const numericMsgId = toNumericId(messageId)
  if (numericMsgId === null || !userId || !Array.isArray(mediaIds) || mediaIds.length === 0) {
    return { linked: 0 }
  }

  const seen = new Set()
  const dedupedIds = []
  for (const mediaId of mediaIds) {
    if (typeof mediaId !== 'string' || !mediaId || seen.has(mediaId)) continue
    seen.add(mediaId)
    dedupedIds.push(mediaId)
  }
  if (dedupedIds.length === 0) {
    return { linked: 0 }
  }

  const rows = dedupedIds.map((mediaId, idx) => ({
    message_id: numericMsgId,
    media_id: mediaId,
    user_id: userId,
    sort_order: idx,
  }))

  const maxAttempts = Number.isInteger(options.maxAttempts) && options.maxAttempts > 0
    ? options.maxAttempts
    : 3
  const baseDelayMs = typeof options.retryDelayMs === 'number' && options.retryDelayMs >= 0
    ? options.retryDelayMs
    : 250

  let lastError = null
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const { error } = await supabase
      .from('message_media')
      .upsert(rows, { onConflict: 'message_id,media_id', ignoreDuplicates: true })

    if (!error) {
      return { linked: rows.length }
    }

    lastError = error
    if (error.code && NON_RETRYABLE_DB_CODES.has(String(error.code))) {
      break
    }

    if (attempt < maxAttempts && baseDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt))
    }
  }

  console.warn('Failed to associate attached images with message.')
  throw new Error(
    lastError?.code && NON_RETRYABLE_DB_CODES.has(String(lastError.code))
      ? 'Unable to attach images to this message due to permissions or invalid reference.'
      : 'Unable to link attached images to message. Please retry.',
  )
}

/**
 * Persist a message inside a conversation.
 */
export async function insertMessage(conversationId, role, content) {
  const numericId = toNumericId(conversationId)
  if (numericId === null) return null

  const { data, error } = await supabase
    .from(MESSAGES_TABLE)
    .insert({
      conversation_id: numericId,
      role,
      content,
    })
    .select('id, created_at, role, content, conversation_id')
    .single()

  if (error) {
    throw new Error(error.message || 'Failed to save message.')
  }

  return data
}

/**
 * Update an existing persisted message's content (enforced by parent-ownership RLS).
 */
export async function updateMessageContent(messageId, content) {
  const numericId = toNumericId(messageId)
  if (numericId === null) return null

  const { data, error } = await supabase
    .from(MESSAGES_TABLE)
    .update({ content })
    .eq('id', numericId)
    .select('id, created_at, role, content, conversation_id')

  if (error) {
    throw new Error(error.message || 'Failed to update message.')
  }

  if (!data || data.length === 0) {
    throw new Error('Message not found or permission denied.')
  }

  return data[0]
}

/**
 * Delete all messages in a conversation created after a given message ID
 * (used when editing and resubmitting an earlier user message).
 */
export async function deleteMessagesAfter(conversationId, afterMessageId) {
  const numericConvId = toNumericId(conversationId)
  const numericMsgId = toNumericId(afterMessageId)
  if (numericConvId === null || numericMsgId === null) return

  const { error } = await supabase
    .from(MESSAGES_TABLE)
    .delete()
    .eq('conversation_id', numericConvId)
    .gt('id', numericMsgId)

  if (error) {
    throw new Error(error.message || 'Failed to remove subsequent messages.')
  }
}

/**
 * Safely invalidate a conversation's rolling summary if an edited message
 * falls at or before `summary_upto_message_id`. Uses a conditional UPDATE
 * so summaries that only cover earlier turns are preserved.
 * Gracefully no-ops if Phase 9 summary columns are not yet deployed.
 */
export async function invalidateSummaryIfNeeded(
  userId,
  conversationId,
  editedMessageId,
) {
  const numericConvId = toNumericId(conversationId)
  const numericMsgId = toNumericId(editedMessageId)
  if (numericConvId === null || numericMsgId === null || !userId) return

  const { error } = await supabase
    .from(CONVERSATIONS_TABLE)
    .update({
      summary: null,
      summary_upto_message_id: null,
      summary_updated_at: null,
    })
    .eq('id', numericConvId)
    .eq('user_id', userId)
    .gte('summary_upto_message_id', numericMsgId)

  if (error) {
    // Before the Phase 9 SQL migration is deployed, summary columns may not exist yet.
    const msg = (error.message || '').toLowerCase()
    if (error.code === '42703' || msg.includes('summary_upto_message_id')) {
      return
    }
    throw new Error(error.message || 'Failed to invalidate conversation summary.')
  }
}
