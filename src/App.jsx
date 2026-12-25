
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { Sidebar } from './components/Sidebar/Sidebar'
import { ChatArea } from './components/ChatArea/ChatArea'
import { MessageInput } from './components/MessageInput/MessageInput'
import { useMediaAttachments } from './hooks/useMediaAttachments'

const LazyAuthScreen = lazy(() => import('./components/Auth/AuthScreen'))
const LazyMemoryModal = lazy(() => import('./components/Memory/MemoryModal'))
const LazyDocumentsModal = lazy(() => import('./components/Documents/DocumentsModal'))
import { useSpeechSynthesis } from './hooks/useSpeechSynthesis'
import { useVoiceRecorder } from './hooks/useVoiceRecorder'
import { API_ENDPOINTS } from './lib/config'
import { supabase } from './lib/supabase'
import { uploadDocument, validateClientDocument } from './lib/documents'
import {
  createConversation,
  deleteConversation,
  deleteMessagesAfter,
  fetchUserConversations,
  insertMessage,
  invalidateSummaryIfNeeded,
  linkMessageMedia,
  renameConversation,
  updateMessageContent,
} from './lib/database'
import './App.css'

const CHAT_API_URL = API_ENDPOINTS.chatStream
const CONVERSATIONS_STORAGE_KEY = 'nexus-ai-conversations'
const ACTIVE_CHAT_STORAGE_KEY = 'nexus-ai-active-chat'
const NEW_CHAT_ATTACHMENT_KEY = '__new__'

const MAX_TITLE_LENGTH = 42

function deriveConversationTitle(content) {
  const normalized = content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_#>-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!normalized) return 'New Conversation'

  const capitalized =
    normalized.charAt(0).toUpperCase() + normalized.slice(1)

  if (capitalized.length <= MAX_TITLE_LENGTH) {
    return capitalized
  }

  const sliced = capitalized.slice(0, MAX_TITLE_LENGTH)
  const lastSpace = sliced.lastIndexOf(' ')
  const cleanCut =
    lastSpace >= Math.floor(MAX_TITLE_LENGTH * 0.5)
      ? sliced.slice(0, lastSpace)
      : sliced
  return `${cleanCut.replace(/[,:;.\-!?]+$/, '').trimEnd()}...`
}

function sanitizeMessage(msg) {
  if (!msg || typeof msg !== 'object') return null
  const hasValidId = typeof msg.id === 'string' || typeof msg.id === 'number'
  const hasValidRole = msg.role === 'user' || msg.role === 'assistant'
  const hasValidContent = typeof msg.content === 'string'
  if (!hasValidId || !hasValidRole || !hasValidContent) return null

  // Drop unfinished empty assistant placeholders
  if (msg.role === 'assistant' && msg.content.trim() === '') return null

  return {
    id: msg.id,
    role: msg.role,
    content: msg.content,
    createdAt: msg.createdAt ?? null,
  }
}

function sanitizeConversation(conv) {
  if (!conv || typeof conv !== 'object') return null
  if (
    typeof conv.id !== 'string' ||
    typeof conv.title !== 'string' ||
    typeof conv.createdAt !== 'number' ||
    !Number.isFinite(conv.createdAt) ||
    !Array.isArray(conv.messages)
  ) {
    return null
  }

  return {
    id: conv.id,
    title: conv.title,
    createdAt: conv.createdAt,
    messages: conv.messages.map(sanitizeMessage).filter(Boolean),
  }
}

function getConversationsStorageKey(userId) {
  return `${CONVERSATIONS_STORAGE_KEY}:${userId}`
}

function getActiveChatStorageKey(userId) {
  return `${ACTIVE_CHAT_STORAGE_KEY}:${userId}`
}

function loadStoredConversations(userId) {
  if (!userId) return []
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(getConversationsStorageKey(userId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map(sanitizeConversation).filter(Boolean)
  } catch {
    return []
  }
}

function loadStoredActiveChatId(userId, validConversations) {
  if (!userId) return null
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const storedId = window.localStorage.getItem(getActiveChatStorageKey(userId))
    if (!storedId) return null
    return validConversations.some((conv) => conv.id === storedId)
      ? storedId
      : null
  } catch {
    return null
  }
}

// Parse a complete Server-Sent Event.
function parseSSEEvent(rawEvent) {
  let eventType = 'message'
  const dataLines = []

  for (const line of rawEvent.split(/\r?\n/)) {
    if (line.startsWith('event:')) {
      eventType = line.slice(6).trim()
    } else if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trimStart())
    }
  }

  if (dataLines.length === 0) return null

  return {
    event: eventType,
    data: JSON.parse(dataLines.join('\n')),
  }
}

/**
 * Main application shell.
 * Owns multi-conversation history, localStorage persistence,
 * active chat selection and real streaming lifecycle.
 */
function App() {
  const [session, setSession] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [loadedUserId, setLoadedUserId] = useState(null)
  const [dbError, setDbError] = useState('')
  const [conversations, setConversations] = useState([])
  const [activeChatId, setActiveChatId] = useState(null)
  const [composerText, setComposerText] = useState('')
  const mediaAttachments = useMediaAttachments(activeChatId)
  const speech = useSpeechSynthesis()
  const voiceRecorder = useVoiceRecorder({
    onTranscript: (transcript) => {
      setComposerText((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript))
    },
  })
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isMemoryOpen, setIsMemoryOpen] = useState(false)
  const [isDocumentsOpen, setIsDocumentsOpen] = useState(false)
  const [documentsRefreshTick, setDocumentsRefreshTick] = useState(0)
  const [attachmentsByChat, setAttachmentsByChat] = useState({})
  const [uploadingFiles, setUploadingFiles] = useState([])
  const [uploadError, setUploadError] = useState('')
  const [useMemory, setUseMemory] = useState(true)
  const [useRetrieval, setUseRetrieval] = useState(true)
  const [memoryNotice, setMemoryNotice] = useState('')
  const [orbActivity, setOrbActivity] = useState('idle')
  const [showWakeHint, setShowWakeHint] = useState(false)

  const abortControllerRef = useRef(null)
  const wakeHintTimerRef = useRef(null)
  const conversationIdRef = useRef(0)
  const activeStreamMsgRef = useRef(null)
  const userId = session?.user?.id ?? null
  const userEmail = session?.user?.email ?? ''
  const dbLoading = Boolean(userId && loadedUserId !== userId)

  const clearWakeHint = useCallback(() => {
    if (wakeHintTimerRef.current !== null) {
      window.clearTimeout(wakeHintTimerRef.current)
      wakeHintTimerRef.current = null
    }
    setShowWakeHint(false)
  }, [])

  const clearPendingTimers = useCallback(() => {
    clearWakeHint()
    if (abortControllerRef.current !== null) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
  }, [clearWakeHint])

  useEffect(() => {
    return () => {
      clearPendingTimers()
    }
  }, [clearPendingTimers])

  // Restore Supabase session and subscribe to auth state changes
  useEffect(() => {
    let isMounted = true

    supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!isMounted) return
        setSession(data?.session ?? null)
      })
      .catch(() => {
        if (!isMounted) return
        setSession(null)
      })
      .finally(() => {
        if (!isMounted) return
        setAuthLoading(false)
      })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!isMounted) return
      setSession(nextSession ?? null)
      if (!nextSession?.user?.id) {
        setConversations([])
        setActiveChatId(null)
        setDbError('')
        setLoadedUserId(null)
      }
      setAuthLoading(false)
    })

    return () => {
      isMounted = false
      subscription.unsubscribe()
    }
  }, [])

  // Load conversations owned by the authenticated user from Supabase
  useEffect(() => {
    if (!userId) return undefined

    let isCancelled = false

    const loadConversations = async () => {
      try {
        let mediaLoadWarning = ''
        const remoteConversations = await fetchUserConversations(userId, {
          onMediaError: (message) => {
            mediaLoadWarning = message
          },
        })
        if (isCancelled) return
        setConversations(remoteConversations)
        setActiveChatId(loadStoredActiveChatId(userId, remoteConversations))
        setDbError(mediaLoadWarning)
      } catch (error) {
        if (isCancelled) return
        const cached = loadStoredConversations(userId)
        setConversations(cached)
        setActiveChatId(loadStoredActiveChatId(userId, cached))
        setDbError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to sync conversations from Supabase.',
        )
      } finally {
        if (!isCancelled) {
          setLoadedUserId(userId)
        }
      }
    }

    loadConversations()

    return () => {
      isCancelled = true
    }
  }, [userId])

  // Cache conversations per user in localStorage as a fallback (excluding empty streaming placeholders)
  useEffect(() => {
    if (!userId || orbActivity === 'responding') return
    try {
      if (typeof window === 'undefined' || !window.localStorage) return
      const serializable = conversations.map((conv) => ({
        ...conv,
        messages: conv.messages.filter(
          (msg) =>
            !(msg.role === 'assistant' && msg.content.trim() === '') &&
            !msg.stopped &&
            !msg.isError,
        ),
      }))
      window.localStorage.setItem(
        getConversationsStorageKey(userId),
        JSON.stringify(serializable),
      )
    } catch {
      // Ignore storage unavailable / QuotaExceededError
    }
  }, [conversations, orbActivity, userId])

  // Persist activeChatId per user safely
  useEffect(() => {
    if (!userId) return
    try {
      if (typeof window === 'undefined' || !window.localStorage) return
      const key = getActiveChatStorageKey(userId)
      if (activeChatId) {
        window.localStorage.setItem(key, activeChatId)
      } else {
        window.localStorage.removeItem(key)
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeChatId, userId])

  const activeConversation =
    conversations.find((conv) => conv.id === activeChatId) ?? null
  const messages = activeConversation ? activeConversation.messages : []

  const streamAssistantResponse = async ({
    targetChatId,
    dbConversationId,
    apiMessages,
    currentConvId,
    replaceAssistantId = null,
    persistedAssistantId = null,
    documentIds = null,
    mediaIds = null,
  }) => {
    setOrbActivity('thinking')
    clearWakeHint()
    wakeHintTimerRef.current = window.setTimeout(() => {
      wakeHintTimerRef.current = null
      setShowWakeHint(true)
    }, 5000)

    const controller = new AbortController()
    abortControllerRef.current = controller

    const assistantId = replaceAssistantId ?? Date.now() + 1
    let assistantMessageCreated = replaceAssistantId !== null
    let receivedContent = ''
    let streamCompleted = false

    activeStreamMsgRef.current = {
      chatId: targetChatId,
      messageId: assistantId,
    }

    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const accessToken = sessionData?.session?.access_token

      if (!accessToken) {
        throw new Error('Your session has expired. Please sign in again.')
      }

      const numericConvId = Number(dbConversationId)
      const requestBody = {
        messages: apiMessages,
        conversation_id:
          Number.isInteger(numericConvId) && numericConvId > 0
            ? numericConvId
            : null,
        use_memory: useMemory,
        use_retrieval: useRetrieval,
      }
      if (Array.isArray(documentIds) && documentIds.length > 0) {
        requestBody.document_ids = documentIds
      }
      if (Array.isArray(mediaIds) && mediaIds.length > 0) {
        requestBody.media_ids = mediaIds
      }

      const response = await fetch(CHAT_API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      })

      if (!response.ok) {
        let errorMessage =
          response.status === 401
            ? 'Your session has expired. Please sign in again.'
            : `Request failed with status ${response.status}`

        if (response.status !== 401) {
          try {
            const errorData = await response.json()
            errorMessage = errorData.detail || errorMessage
          } catch {
            // Keep the original HTTP error.
          }
        }

        throw new Error(errorMessage)
      }

      if (!response.body) {
        throw new Error('Streaming response body is unavailable.')
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''

      const processEvent = (rawEvent) => {
        if (!rawEvent.trim()) return

        const parsedEvent = parseSSEEvent(rawEvent)
        if (!parsedEvent) return

        clearWakeHint()

        if (parsedEvent.event === 'tool_start') {
          if (
            conversationIdRef.current !== currentConvId ||
            controller.signal.aborted
          ) {
            return
          }
          const toolEvent = {
            id: parsedEvent.data?.id || `tool-${Date.now()}`,
            name: parsedEvent.data?.name || 'tool',
            status: 'running',
            summary: parsedEvent.data?.summary || '',
          }
          if (!assistantMessageCreated) {
            assistantMessageCreated = true
            setOrbActivity('thinking')
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: [
                      ...conv.messages,
                      {
                        id: assistantId,
                        role: 'assistant',
                        content: '',
                        createdAt: new Date().toISOString(),
                        toolEvents: [toolEvent],
                      },
                    ],
                  }
                  : conv,
              ),
            )
          } else {
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: conv.messages.map((msg) =>
                      msg.id === assistantId
                        ? {
                          ...msg,
                          toolEvents: [...(msg.toolEvents ?? []), toolEvent],
                        }
                        : msg,
                    ),
                  }
                  : conv,
              ),
            )
          }
        } else if (
          parsedEvent.event === 'tool_result' ||
          parsedEvent.event === 'tool_error'
        ) {
          if (
            conversationIdRef.current !== currentConvId ||
            controller.signal.aborted
          ) {
            return
          }
          const eventId = parsedEvent.data?.id
          const nextStatus =
            parsedEvent.event === 'tool_result' ? 'success' : 'error'
          const nextSummary = parsedEvent.data?.summary || ''
          setConversations((prev) =>
            prev.map((conv) =>
              conv.id === targetChatId
                ? {
                  ...conv,
                  messages: conv.messages.map((msg) =>
                    msg.id === assistantId
                      ? {
                        ...msg,
                        toolEvents: (msg.toolEvents ?? []).map((te) =>
                          te.id === eventId
                            ? {
                              ...te,
                              status: nextStatus,
                              summary: nextSummary || te.summary,
                            }
                            : te,
                        ),
                      }
                      : msg,
                  ),
                }
                : conv,
            ),
          )
        } else if (parsedEvent.event === 'sources') {
          if (
            conversationIdRef.current !== currentConvId ||
            controller.signal.aborted
          ) {
            return
          }
          const incoming = Array.isArray(parsedEvent.data?.sources)
            ? parsedEvent.data.sources.filter(
              (s) =>
                s &&
                typeof s.url === 'string' &&
                /^https?:\/\//i.test(s.url.trim()),
            )
            : []
          if (incoming.length === 0) return

          if (!assistantMessageCreated) {
            assistantMessageCreated = true
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: [
                      ...conv.messages,
                      {
                        id: assistantId,
                        role: 'assistant',
                        content: '',
                        createdAt: new Date().toISOString(),
                        sources: incoming,
                      },
                    ],
                  }
                  : conv,
              ),
            )
          } else {
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: conv.messages.map((msg) => {
                      if (msg.id !== assistantId) return msg
                      const existing = Array.isArray(msg.sources) ? msg.sources : []
                      const seen = new Set(existing.map((s) => s.url))
                      const merged = [...existing]
                      for (const item of incoming) {
                        if (!seen.has(item.url)) {
                          seen.add(item.url)
                          merged.push(item)
                        }
                      }
                      return { ...msg, sources: merged }
                    }),
                  }
                  : conv,
              ),
            )
          }
        } else if (parsedEvent.event === 'document_sources') {
          if (
            conversationIdRef.current !== currentConvId ||
            controller.signal.aborted
          ) {
            return
          }
          const incoming = Array.isArray(parsedEvent.data?.document_sources)
            ? parsedEvent.data.document_sources.filter(
              (d) =>
                d &&
                typeof d.document_id === 'string' &&
                typeof d.filename === 'string',
            )
            : []
          if (incoming.length === 0) return

          if (!assistantMessageCreated) {
            assistantMessageCreated = true
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: [
                      ...conv.messages,
                      {
                        id: assistantId,
                        role: 'assistant',
                        content: '',
                        createdAt: new Date().toISOString(),
                        documentSources: incoming,
                      },
                    ],
                  }
                  : conv,
              ),
            )
          } else {
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: conv.messages.map((msg) => {
                      if (msg.id !== assistantId) return msg
                      const existing = Array.isArray(msg.documentSources)
                        ? msg.documentSources
                        : []
                      const seen = new Set(
                        existing.map(
                          (d) =>
                            `${d.document_id}:${d.chunk_index}:${d.page_number ?? 'na'}`,
                        ),
                      )
                      const merged = [...existing]
                      for (const item of incoming) {
                        const key = `${item.document_id}:${item.chunk_index}:${item.page_number ?? 'na'}`
                        if (!seen.has(key)) {
                          seen.add(key)
                          merged.push(item)
                        }
                      }
                      return { ...msg, documentSources: merged }
                    }),
                  }
                  : conv,
              ),
            )
          }
        } else if (parsedEvent.event === 'chunk') {
          const text = parsedEvent.data?.text

          if (typeof text !== 'string' || !text) return

          if (
            conversationIdRef.current !== currentConvId ||
            controller.signal.aborted
          ) {
            return
          }

          receivedContent += text

          if (!assistantMessageCreated) {
            assistantMessageCreated = true
            setOrbActivity('responding')

            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: [
                      ...conv.messages,
                      {
                        id: assistantId,
                        role: 'assistant',
                        content: receivedContent,
                        createdAt: new Date().toISOString(),
                      },
                    ],
                  }
                  : conv,
              ),
            )
          } else {
            setOrbActivity('responding')
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: conv.messages.map((msg) =>
                      msg.id === assistantId
                        ? {
                          ...msg,
                          content: receivedContent,
                          stopped: false,
                          isError: false,
                        }
                        : msg,
                    ),
                  }
                  : conv,
              ),
            )
          }
        } else if (parsedEvent.event === 'memory_saved') {
          const savedContent = parsedEvent.data?.content
          if (typeof savedContent === 'string' && savedContent.trim()) {
            setMemoryNotice(
              parsedEvent.data?.duplicate
                ? `Already remembered: "${savedContent}"`
                : `Saved to memory: "${savedContent}"`,
            )
          }
        } else if (parsedEvent.event === 'done') {
          streamCompleted = true
        } else if (parsedEvent.event === 'error') {
          throw new Error(
            parsedEvent.data?.message ||
            'The AI service could not generate a response.',
          )
        }
      }

      while (true) {
        const { value, done } = await reader.read()

        if (
          conversationIdRef.current !== currentConvId ||
          controller.signal.aborted
        ) {
          await reader.cancel()
          return
        }

        if (done) break

        buffer += decoder.decode(value, { stream: true })

        const events = buffer.split(/\r?\n\r?\n/)
        buffer = events.pop() ?? ''

        for (const event of events) {
          processEvent(event)
        }
      }

      buffer += decoder.decode()

      if (buffer.trim()) {
        processEvent(buffer)
      }

      if (!streamCompleted) {
        throw new Error('The AI stream ended unexpectedly.')
      }

      if (!receivedContent.trim()) {
        throw new Error('The AI returned an empty response.')
      }

      // Persist only completed responses (update in-place when regenerating)
      if (persistedAssistantId !== null) {
        updateMessageContent(persistedAssistantId, receivedContent)
          .then((updated) => {
            if (!updated) return
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: conv.messages.map((msg) =>
                      msg.id === assistantId
                        ? { ...msg, id: updated.id, createdAt: updated.created_at || msg.createdAt }
                        : msg,
                    ),
                  }
                  : conv,
              ),
            )
          })
          .catch((error) => {
            setDbError(
              error instanceof Error && error.message
                ? error.message
                : 'Unable to update assistant response in Supabase.',
            )
          })
      } else if (dbConversationId) {
        insertMessage(dbConversationId, 'assistant', receivedContent)
          .then((saved) => {
            if (!saved) return
            setConversations((prev) =>
              prev.map((conv) =>
                conv.id === targetChatId
                  ? {
                    ...conv,
                    messages: conv.messages.map((msg) =>
                      msg.id === assistantId
                        ? { ...msg, id: saved.id, createdAt: saved.created_at || msg.createdAt }
                        : msg,
                    ),
                  }
                  : conv,
              ),
            )
          })
          .catch((error) => {
            setDbError(
              error instanceof Error && error.message
                ? error.message
                : 'Unable to save assistant response to Supabase.',
            )
          })
      }

      setOrbActivity('idle')
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) {
        return
      }

      if (conversationIdRef.current !== currentConvId) {
        return
      }

      const errorMessage =
        error instanceof Error && error.message
          ? error.message
          : 'Unable to reach the backend server.'

      if (assistantMessageCreated) {
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetChatId
              ? {
                ...conv,
                messages: conv.messages.map((msg) =>
                  msg.id === assistantId
                    ? {
                      ...msg,
                      content: `Error: ${errorMessage}`,
                      isError: true,
                      stopped: false,
                    }
                    : msg,
                ),
              }
              : conv,
          ),
        )
      } else {
        const errorId = Date.now() + 1
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetChatId
              ? {
                ...conv,
                messages: [
                  ...conv.messages,
                  {
                    id: errorId,
                    role: 'assistant',
                    content: `Error: ${errorMessage}`,
                    createdAt: new Date().toISOString(),
                    isError: true,
                  },
                ],
              }
              : conv,
          ),
        )
      }

      setOrbActivity('idle')
    } finally {
      clearWakeHint()
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      if (activeStreamMsgRef.current?.messageId === assistantId) {
        activeStreamMsgRef.current = null
      }
    }
  }

  const handleStopGeneration = () => {
    conversationIdRef.current += 1
    const activeStream = activeStreamMsgRef.current
    clearPendingTimers()
    activeStreamMsgRef.current = null

    if (activeStream) {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === activeStream.chatId
            ? {
              ...conv,
              messages: conv.messages.map((msg) =>
                msg.id === activeStream.messageId && msg.content.trim() !== ''
                  ? { ...msg, stopped: true }
                  : msg,
              ),
            }
            : conv,
        ),
      )
    }

    setOrbActivity('idle')
  }

  const handleSendMessage = async (rawContent) => {
    const content = rawContent.trim()
    const pendingImages = mediaAttachments.getPendingForChat(activeChatId)
    if ((!content && pendingImages.length === 0) || orbActivity !== 'idle' || mediaAttachments.isUploading) return
    setComposerText('')
    voiceRecorder.cancelRecording()

    clearPendingTimers()
    const currentConvId = conversationIdRef.current
    const now = Date.now()
    const attachedMediaIds = pendingImages.map((img) => img.id)
    const userMessage = {
      id: now,
      role: 'user',
      content,
      createdAt: new Date(now).toISOString(),
      ...(pendingImages.length > 0 ? { media: pendingImages } : {}),
    }

    const previousMessages = (activeConversation?.messages ?? []).filter(
      (msg) => !msg.isError && !msg.stopped,
    )
    const apiMessages = [...previousMessages, userMessage]
      .filter(
        (msg, idx, arr) =>
          (typeof msg.content === 'string' && msg.content.trim() !== '') ||
          (idx === arr.length - 1 && attachedMediaIds.length > 0),
      )
      .map(({ id, role, content: messageContent }) => {
        const numId = Number(id)
        return {
          id: Number.isInteger(numId) && numId > 0 && numId < 1000000000000 ? numId : null,
          role,
          content: messageContent,
        }
      })

    let targetChatId = activeChatId
    let dbConversationId = targetChatId
    const attachmentKeyBeforeSend =
      targetChatId !== null ? String(targetChatId) : NEW_CHAT_ATTACHMENT_KEY
    const activeAttachmentDocs = attachmentsByChat[attachmentKeyBeforeSend] ?? []
    const attachedDocumentIds = activeAttachmentDocs.map((doc) => doc.id)
    setUploadError('')

    if (targetChatId === null) {
      const newTitle = deriveConversationTitle(content || pendingImages[0]?.filename || 'Image analysis')
      try {
        const created = await createConversation(userId, newTitle)
        targetChatId = created.id
        dbConversationId = created.id
        setDbError('')
        const newConversation = {
          id: targetChatId,
          title: created.title,
          createdAt: created.createdAt,
          messages: [userMessage],
        }
        setConversations((prev) => [newConversation, ...prev])
        setActiveChatId(targetChatId)
        if (activeAttachmentDocs.length > 0) {
          setAttachmentsByChat((prev) => {
            const next = { ...prev }
            next[String(targetChatId)] = activeAttachmentDocs
            delete next[NEW_CHAT_ATTACHMENT_KEY]
            return next
          })
        }
      } catch (error) {
        targetChatId = `chat-${now}`
        dbConversationId = null
        setDbError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to save conversation to Supabase.',
        )
        const newConversation = {
          id: targetChatId,
          title: newTitle,
          createdAt: now,
          messages: [userMessage],
        }
        setConversations((prev) => [newConversation, ...prev])
        setActiveChatId(targetChatId)
      }
    } else {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === targetChatId
            ? { ...conv, messages: [...conv.messages, userMessage] }
            : conv,
        ),
      )
    }

    // Clear pending image chips for this chat now that the message is queued
    // (keep preview object URLs alive because they are displayed inside the message bubble)
    if (pendingImages.length > 0) {
      mediaAttachments.clearPendingForChat(activeChatId, { revokePreviews: false })
    }

    if (dbConversationId) {
      const persistContent = content || ''
      insertMessage(dbConversationId, 'user', persistContent)
        .then(async (saved) => {
          if (!saved) return
          if (attachedMediaIds.length > 0 && userId) {
            try {
              await linkMessageMedia(userId, saved.id, attachedMediaIds)
            } catch (linkErr) {
              setDbError(
                linkErr instanceof Error && linkErr.message
                  ? linkErr.message
                  : 'Unable to link attached images to message.',
              )
            }
          }
          setConversations((prev) =>
            prev.map((conv) =>
              conv.id === targetChatId
                ? {
                  ...conv,
                  messages: conv.messages.map((msg) =>
                    msg.id === userMessage.id
                      ? {
                        ...msg,
                        id: saved.id,
                        createdAt: saved.created_at || msg.createdAt,
                      }
                      : msg,
                  ),
                }
                : conv,
            ),
          )
        })
        .catch((error) => {
          setDbError(
            error instanceof Error && error.message
              ? error.message
              : 'Unable to save message to Supabase.',
          )
        })
    }

    await streamAssistantResponse({
      targetChatId,
      dbConversationId,
      apiMessages,
      currentConvId,
      documentIds: attachedDocumentIds.length > 0 ? attachedDocumentIds : null,
      mediaIds: attachedMediaIds.length > 0 ? attachedMediaIds : null,
    })
  }

  const handleRegenerateResponse = async (assistantMessageId) => {
    if (!activeConversation || orbActivity !== 'idle') return

    const targetIndex = activeConversation.messages.findIndex(
      (msg) => msg.id === assistantMessageId && msg.role === 'assistant',
    )
    if (targetIndex === -1) return

    const targetMessage = activeConversation.messages[targetIndex]
    const rawContextMessages = activeConversation.messages
      .slice(0, targetIndex)
      .filter((msg) => !msg.isError && !msg.stopped)

    const lastUserInContext = rawContextMessages[rawContextMessages.length - 1]
    const regenMediaIds = Array.isArray(lastUserInContext?.media)
      ? lastUserInContext.media.map((m) => m.id).filter(Boolean)
      : []

    const contextMessages = rawContextMessages.filter(
      (msg, idx, arr) =>
        (typeof msg.content === 'string' && msg.content.trim() !== '') ||
        (idx === arr.length - 1 && regenMediaIds.length > 0),
    )

    if (
      contextMessages.length === 0 ||
      contextMessages[contextMessages.length - 1].role !== 'user'
    ) {
      return
    }

    clearPendingTimers()
    const currentConvId = conversationIdRef.current
    const targetChatId = activeConversation.id
    const apiMessages = contextMessages.map(({ role, content }) => ({
      role,
      content,
    }))

    // Clear the target assistant message visually and keep any real DB ID for in-place update
    const hasPersistedAssistantId =
      Number.isInteger(Number(targetMessage.id)) &&
      Number(targetMessage.id) > 0 &&
      !targetMessage.isError &&
      !targetMessage.stopped

    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === targetChatId
          ? {
            ...conv,
            messages: conv.messages.map((msg) =>
              msg.id === assistantMessageId
                ? {
                  ...msg,
                  content: '',
                  isError: false,
                  stopped: false,
                  toolEvents: [],
                  sources: [],
                }
                : msg,
            ),
          }
          : conv,
      ),
    )

    await streamAssistantResponse({
      targetChatId,
      dbConversationId: targetChatId,
      apiMessages,
      currentConvId,
      replaceAssistantId: assistantMessageId,
      persistedAssistantId: hasPersistedAssistantId ? targetMessage.id : null,
      mediaIds: regenMediaIds.length > 0 ? regenMediaIds : null,
    })
  }

  const revokeMessageBlobPreviews = useCallback(
    (messagesToClean, { retainedMessages = [], keepPendingChatId = null } = {}) => {
      if (!Array.isArray(messagesToClean) || messagesToClean.length === 0) return

      const retainedUrls = new Set()
      for (const msg of retainedMessages) {
        for (const item of msg?.media ?? []) {
          if (item?.previewUrl && item.previewUrl.startsWith('blob:')) {
            retainedUrls.add(item.previewUrl)
          }
        }
      }

      if (keepPendingChatId !== null && keepPendingChatId !== undefined) {
        for (const item of mediaAttachments.getPendingForChat(keepPendingChatId)) {
          if (item?.previewUrl && item.previewUrl.startsWith('blob:')) {
            retainedUrls.add(item.previewUrl)
          }
        }
        for (const item of mediaAttachments.currentUploading ?? []) {
          if (item?.previewUrl && item.previewUrl.startsWith('blob:')) {
            retainedUrls.add(item.previewUrl)
          }
        }
      }

      for (const msg of messagesToClean) {
        for (const item of msg?.media ?? []) {
          if (
            item?.previewUrl &&
            item.previewUrl.startsWith('blob:') &&
            !retainedUrls.has(item.previewUrl)
          ) {
            mediaAttachments.revokePreviewUrl(item.previewUrl)
          }
        }
      }
    },
    [mediaAttachments],
  )

  const handleEditMessage = async (userMessageId, rawContent) => {
    const content = rawContent.trim()
    if (!content || !activeConversation || orbActivity !== 'idle') return

    const targetIndex = activeConversation.messages.findIndex(
      (msg) => msg.id === userMessageId && msg.role === 'user',
    )
    if (targetIndex === -1) return

    const targetChatId = activeConversation.id
    const removedMessages = activeConversation.messages.slice(targetIndex + 1)
    const truncatedHistory = activeConversation.messages
      .slice(0, targetIndex + 1)
      .map((msg) =>
        msg.id === userMessageId ? { ...msg, content } : msg,
      )

    const isPersistedUserMsg =
      Number.isInteger(Number(userMessageId)) && Number(userMessageId) > 0

    if (isPersistedUserMsg) {
      try {
        await updateMessageContent(userMessageId, content)
        await deleteMessagesAfter(targetChatId, userMessageId)
        await invalidateSummaryIfNeeded(userId, targetChatId, userMessageId)
        setDbError('')
      } catch (error) {
        setDbError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to update message in Supabase.',
        )
        return
      }
    }

    clearPendingTimers()
    const currentConvId = conversationIdRef.current

    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === targetChatId
          ? { ...conv, messages: truncatedHistory }
          : conv,
      ),
    )
    revokeMessageBlobPreviews(removedMessages, {
      retainedMessages: truncatedHistory,
      keepPendingChatId: targetChatId,
    })

    const editedTargetMsg = truncatedHistory[truncatedHistory.length - 1]
    const editMediaIds = Array.isArray(editedTargetMsg?.media)
      ? editedTargetMsg.media.map((m) => m.id).filter(Boolean)
      : []

    const apiMessages = truncatedHistory
      .filter(
        (msg, idx, arr) =>
          !msg.isError &&
          !msg.stopped &&
          ((typeof msg.content === 'string' && msg.content.trim() !== '') ||
            (idx === arr.length - 1 && editMediaIds.length > 0)),
      )
      .map(({ role, content: msgContent }) => ({ role, content: msgContent }))

    await streamAssistantResponse({
      targetChatId,
      dbConversationId: targetChatId,
      apiMessages,
      currentConvId,
      mediaIds: editMediaIds.length > 0 ? editMediaIds : null,
    })
  }

  const currentAttachmentKey =
    activeChatId !== null ? String(activeChatId) : NEW_CHAT_ATTACHMENT_KEY
  const currentAttachments = attachmentsByChat[currentAttachmentKey] ?? []

  const handleUploadFiles = async (files) => {
    if (!Array.isArray(files) || files.length === 0) return
    setUploadError('')

    const targetKey = currentAttachmentKey
    const numericConvId = Number(activeChatId)
    const uploadConversationId =
      activeChatId !== null && Number.isInteger(numericConvId) && numericConvId > 0
        ? numericConvId
        : null

    const errors = []
    for (const file of files) {
      const validationError = validateClientDocument(file)
      if (validationError) {
        errors.push(`${file.name}: ${validationError}`)
        continue
      }

      setUploadingFiles((prev) => [...prev, file.name])
      try {
        const uploadedDoc = await uploadDocument(file, {
          conversationId: uploadConversationId,
        })
        setAttachmentsByChat((prev) => {
          const existing = prev[targetKey] ?? []
          if (existing.some((d) => d.id === uploadedDoc.id)) return prev
          return {
            ...prev,
            [targetKey]: [...existing, uploadedDoc],
          }
        })
        setDocumentsRefreshTick((prev) => prev + 1)
      } catch (error) {
        errors.push(
          `${file.name}: ${
            error instanceof Error && error.message
              ? error.message
              : 'Upload failed.'
          }`,
        )
      } finally {
        setUploadingFiles((prev) => {
          const idx = prev.indexOf(file.name)
          if (idx === -1) return prev
          return [...prev.slice(0, idx), ...prev.slice(idx + 1)]
        })
      }
    }

    if (errors.length > 0) {
      setUploadError(errors.join(' | '))
    }
  }

  const handleRemoveAttachment = (docId) => {
    setAttachmentsByChat((prev) => {
      const existing = prev[currentAttachmentKey] ?? []
      const nextList = existing.filter((d) => d.id !== docId)
      const next = { ...prev }
      if (nextList.length === 0) {
        delete next[currentAttachmentKey]
      } else {
        next[currentAttachmentKey] = nextList
      }
      return next
    })
  }

  const handleDocumentDeleted = (docId) => {
    setAttachmentsByChat((prev) => {
      const next = {}
      for (const [key, list] of Object.entries(prev)) {
        const filtered = list.filter((d) => d.id !== docId)
        if (filtered.length > 0) {
          next[key] = filtered
        }
      }
      return next
    })
  }

  const handleSelectChat = (chatId) => {
    if (chatId === activeChatId) return
    conversationIdRef.current += 1
    clearPendingTimers()
    voiceRecorder.cancelRecording()
    speech.stop()
    setOrbActivity('idle')
    setUploadError('')
    setActiveChatId(chatId)
  }

  const handleNewChat = () => {
    conversationIdRef.current += 1
    clearPendingTimers()
    voiceRecorder.cancelRecording()
    speech.stop()
    setOrbActivity('idle')
    setUploadError('')
    setAttachmentsByChat((prev) => {
      if (!prev[NEW_CHAT_ATTACHMENT_KEY]) return prev
      const next = { ...prev }
      delete next[NEW_CHAT_ATTACHMENT_KEY]
      return next
    })
    setActiveChatId(null)
  }

  const handleDeleteChat = async (chatId) => {
    if (userId) {
      try {
        await deleteConversation(userId, chatId)
        setDbError('')
      } catch (error) {
        setDbError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to delete conversation from Supabase.',
        )
        return
      }
    }

    if (chatId === activeChatId) {
      conversationIdRef.current += 1
      clearPendingTimers()
      setOrbActivity('idle')
      setActiveChatId(null)
    }

    const deletedConv = conversations.find((conv) => conv.id === chatId)
    if (deletedConv) {
      revokeMessageBlobPreviews(deletedConv.messages)
    }
    mediaAttachments.clearPendingForChat(chatId, { revokePreviews: true })
    setConversations((prev) => prev.filter((conv) => conv.id !== chatId))
  }

  const handleRenameChat = async (chatId, newTitle) => {
    const trimmed = newTitle.trim()
    if (!trimmed) return

    const target = conversations.find((conv) => conv.id === chatId)
    if (!target || target.title === trimmed) return
    const previousTitle = target.title

    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === chatId ? { ...conv, title: trimmed } : conv,
      ),
    )

    if (userId) {
      try {
        await renameConversation(userId, chatId, trimmed)
        setDbError('')
      } catch (error) {
        // Roll back local state if Supabase rejects the rename
        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === chatId ? { ...conv, title: previousTitle } : conv,
          ),
        )
        setDbError(
          error instanceof Error && error.message
            ? error.message
            : 'Unable to rename conversation in Supabase.',
        )
      }
    }
  }

  const handleSignOut = async () => {
    conversationIdRef.current += 1
    clearPendingTimers()
    setOrbActivity('idle')
    if (userId) {
      try {
        window.localStorage.removeItem(getConversationsStorageKey(userId))
        window.localStorage.removeItem(getActiveChatStorageKey(userId))
      } catch {
        // Ignore storage errors
      }
    }
    setConversations([])
    setActiveChatId(null)
    setComposerText('')
    voiceRecorder.cancelRecording()
    speech.stop()
    setAttachmentsByChat({})
    setUploadingFiles([])
    setUploadError('')
    mediaAttachments.clearAll()
    setDbError('')
    await supabase.auth.signOut()
  }

  if (authLoading) {
    return (
      <div className="h-screen w-screen overflow-hidden bg-[#020611] text-[#8d9bb5] flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm">
          <span className="h-2 w-2 rounded-full bg-[#12d9f5] shadow-[0_0_10px_#12d9f5] animate-pulse" />
          <span>Loading NEXUS AI...</span>
        </div>
      </div>
    )
  }

  if (!session) {
    return (
      <Suspense
        fallback={
          <div className="h-screen w-screen overflow-hidden bg-[#020611] text-[#8d9bb5] flex items-center justify-center">
            <div className="flex items-center gap-2.5 text-sm">
              <span className="h-2 w-2 rounded-full bg-[#12d9f5] shadow-[0_0_10px_#12d9f5] animate-pulse" />
              <span>Loading sign in...</span>
            </div>
          </div>
        }
      >
        <LazyAuthScreen />
      </Suspense>
    )
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#020611] text-[#f2f6ff] flex">
      <Sidebar
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        conversations={conversations}
        activeChatId={activeChatId}
        onSelectChat={handleSelectChat}
        onNewChat={handleNewChat}
        onDeleteChat={handleDeleteChat}
        onRenameChat={handleRenameChat}
        userEmail={userEmail}
        onSignOut={handleSignOut}
        onOpenMemory={() => setIsMemoryOpen(true)}
        onOpenDocuments={() => setIsDocumentsOpen(true)}
      />

      <main className="flex-1 min-w-0 h-full flex flex-col">
        {memoryNotice && (
          <div
            role="status"
            className="mx-4 mt-2 flex items-center justify-between gap-2 rounded-lg border border-[#12d9f5]/35 bg-[#092136]/75 px-3 py-1.5 text-xs text-[#d8f7ff]"
          >
            <span className="truncate">{memoryNotice}</span>
            <button
              type="button"
              onClick={() => setMemoryNotice('')}
              className="shrink-0 text-[#d8f7ff]/80 hover:text-white cursor-pointer"
              aria-label="Dismiss memory notice"
            >
              ✕
            </button>
          </div>
        )}
        {dbError && (
          <div
            role="alert"
            className="mx-4 mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-950/35 px-3 py-1.5 text-xs text-amber-200"
          >
            <span className="truncate">{dbError}</span>
            <button
              type="button"
              onClick={() => setDbError('')}
              className="shrink-0 text-amber-200/80 hover:text-amber-100 cursor-pointer"
              aria-label="Dismiss notice"
            >
              ✕
            </button>
          </div>
        )}
        {dbLoading && conversations.length === 0 && (
          <div className="px-4 pt-2 text-center text-[11px] text-[#6b7a99]">
            Syncing conversations...
          </div>
        )}
        <ChatArea
          messages={messages}
          onOpenMenu={() => setIsMobileMenuOpen(true)}
          activityState={orbActivity}
          onChangeActivityState={setOrbActivity}
          onRegenerate={handleRegenerateResponse}
          onEditMessage={handleEditMessage}
          onRetry={handleRegenerateResponse}
          speechSupported={speech.supported}
          speechStatus={speech.status}
          speakingMessageId={speech.speakingMessageId}
          onSpeakMessage={speech.speak}
          onPauseSpeech={speech.pause}
          onResumeSpeech={speech.resume}
          onStopSpeech={speech.stop}
        />
        {showWakeHint && orbActivity === 'thinking' && (
          <div
            role="status"
            aria-live="polite"
            className="mx-auto mb-1 flex items-center justify-center gap-2 text-[11px] text-[#8d9bb5]"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#12d9f5]/80 animate-pulse" />
            <span>Waking up Nexus AI...</span>
          </div>
        )}
        <MessageInput
          value={composerText}
          onChange={setComposerText}
          onSend={handleSendMessage}
          onStop={handleStopGeneration}
          isGenerating={orbActivity !== 'idle'}
          attachments={currentAttachments}
          uploadingFiles={uploadingFiles}
          uploadError={uploadError}
          onUploadFiles={handleUploadFiles}
          onRemoveAttachment={handleRemoveAttachment}
          onDismissUploadError={() => setUploadError('')}
          imageAttachments={mediaAttachments.currentImages}
          uploadingImages={mediaAttachments.currentUploading}
          imageUploadError={mediaAttachments.currentError}
          onUploadImages={(files) =>
            mediaAttachments.uploadImages(files, { conversationId: activeChatId })
          }
          onRemoveImage={(mediaId) => mediaAttachments.removeImage(mediaId, activeChatId)}
          onDismissImageError={() => mediaAttachments.dismissError(activeChatId)}
          voiceStatus={voiceRecorder.status}
          voiceElapsedSeconds={voiceRecorder.elapsedSeconds}
          voiceMaxSeconds={voiceRecorder.maxSeconds}
          voiceError={voiceRecorder.error}
          onStartVoice={voiceRecorder.startRecording}
          onStopVoice={voiceRecorder.stopAndTranscribe}
          onCancelVoice={voiceRecorder.cancelRecording}
          onDismissVoiceError={voiceRecorder.dismissError}
        />
      </main>

      {isDocumentsOpen && (
        <Suspense fallback={null}>
          <LazyDocumentsModal
            isOpen={isDocumentsOpen}
            onClose={() => setIsDocumentsOpen(false)}
            onDocumentDeleted={handleDocumentDeleted}
            refreshTrigger={documentsRefreshTick}
          />
        </Suspense>
      )}

      {isMemoryOpen && (
        <Suspense fallback={null}>
          <LazyMemoryModal
            isOpen={isMemoryOpen}
            onClose={() => setIsMemoryOpen(false)}
            useMemory={useMemory}
            onToggleMemory={setUseMemory}
            useRetrieval={useRetrieval}
            onToggleRetrieval={setUseRetrieval}
          />
        </Suspense>
      )}
    </div>
  )
}

export default App
