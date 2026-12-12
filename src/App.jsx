
import { useCallback, useEffect, useRef, useState } from 'react'
import { Sidebar } from './components/Sidebar/Sidebar'
import { ChatArea } from './components/ChatArea/ChatArea'
import { MessageInput } from './components/MessageInput/MessageInput'
import './App.css'

const CHAT_API_URL = 'http://localhost:8000/chat'
const CONVERSATIONS_STORAGE_KEY = 'nexus-ai-conversations'
const ACTIVE_CHAT_STORAGE_KEY = 'nexus-ai-active-chat'

function deriveConversationTitle(content) {
  const normalized = content.replace(/[`*_#>-]+/g, ' ').replace(/\s+/g, ' ').trim()
  if (!normalized) return 'New Conversation'
  return normalized.length > 36 ? `${normalized.slice(0, 36).trimEnd()}...` : normalized
}

function sanitizeMessage(msg) {
  if (!msg || typeof msg !== 'object') return null
  const hasValidId = typeof msg.id === 'string' || typeof msg.id === 'number'
  const hasValidRole = msg.role === 'user' || msg.role === 'assistant'
  const hasValidContent = typeof msg.content === 'string'
  if (!hasValidId || !hasValidRole || !hasValidContent) return null

  // Drop unfinished empty assistant placeholders
  if (msg.role === 'assistant' && msg.content.trim() === '') return null

  return { id: msg.id, role: msg.role, content: msg.content }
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

function loadStoredConversations() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return []
    const raw = window.localStorage.getItem(CONVERSATIONS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.map(sanitizeConversation).filter(Boolean)
  } catch {
    return []
  }
}

function loadStoredActiveChatId(validConversations) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null
    const storedId = window.localStorage.getItem(ACTIVE_CHAT_STORAGE_KEY)
    if (!storedId) return null
    return validConversations.some((conv) => conv.id === storedId)
      ? storedId
      : null
  } catch {
    return null
  }
}

/**
 * Main application shell.
 * Owns multi-conversation history, localStorage persistence, active chat selection,
 * orb activity state, and simulated streaming lifecycle.
 */
function App() {
  const [conversations, setConversations] = useState(() =>
    loadStoredConversations(),
  )
  const [activeChatId, setActiveChatId] = useState(() =>
    loadStoredActiveChatId(loadStoredConversations()),
  )
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [orbActivity, setOrbActivity] = useState('idle')

  const timersRef = useRef({ thinkTimeout: null, streamInterval: null })
  const abortControllerRef = useRef(null)
  const conversationIdRef = useRef(0)

  const clearPendingTimers = useCallback(() => {
    if (abortControllerRef.current !== null) {
      abortControllerRef.current.abort()
      abortControllerRef.current = null
    }
    if (timersRef.current.thinkTimeout !== null) {
      clearTimeout(timersRef.current.thinkTimeout)
      timersRef.current.thinkTimeout = null
    }
    if (timersRef.current.streamInterval !== null) {
      clearInterval(timersRef.current.streamInterval)
      timersRef.current.streamInterval = null
    }
  }, [])

  useEffect(() => {
    return () => {
      clearPendingTimers()
    }
  }, [clearPendingTimers])

  // Persist conversations (excluding empty streaming placeholders; skip intermediate ticks while responding)
  useEffect(() => {
    if (orbActivity === 'responding') return
    try {
      if (typeof window === 'undefined' || !window.localStorage) return
      const serializable = conversations.map((conv) => ({
        ...conv,
        messages: conv.messages.filter(
          (msg) => !(msg.role === 'assistant' && msg.content.trim() === ''),
        ),
      }))
      window.localStorage.setItem(
        CONVERSATIONS_STORAGE_KEY,
        JSON.stringify(serializable),
      )
    } catch {
      // Ignore storage unavailable / QuotaExceededError
    }
  }, [conversations, orbActivity])

  // Persist activeChatId safely
  useEffect(() => {
    try {
      if (typeof window === 'undefined' || !window.localStorage) return
      if (activeChatId) {
        window.localStorage.setItem(ACTIVE_CHAT_STORAGE_KEY, activeChatId)
      } else {
        window.localStorage.removeItem(ACTIVE_CHAT_STORAGE_KEY)
      }
    } catch {
      // Ignore storage errors
    }
  }, [activeChatId])

  const activeConversation =
    conversations.find((conv) => conv.id === activeChatId) ?? null
  const messages = activeConversation ? activeConversation.messages : []

  const handleSendMessage = async (rawContent) => {
    const content = rawContent.trim()
    if (!content || orbActivity !== 'idle') return

    clearPendingTimers()
    const currentConvId = conversationIdRef.current
    const now = Date.now()
    const userMessage = { id: now, role: 'user', content }

    // Prepare the complete conversation history for the backend.
    // React state updates are scheduled, so combine the existing history
    // with the new user message before updating the conversation state.
    const previousMessages = activeConversation?.messages ?? []

    const requestMessages = [
      ...previousMessages,
      userMessage,
    ]

    // Send only role and content. Message IDs are frontend-only.
    const apiMessages = requestMessages
      .filter(
        (msg) =>
          typeof msg.content === 'string' &&
          msg.content.trim() !== '',
      )
      .map(({ role, content: messageContent }) => ({
        role,
        content: messageContent,
      }))

    let targetChatId = activeChatId
    if (targetChatId === null) {
      targetChatId = `chat-${now}`
      const newConversation = {
        id: targetChatId,
        title: deriveConversationTitle(content),
        createdAt: now,
        messages: [userMessage],
      }
      setConversations((prev) => [newConversation, ...prev])
      setActiveChatId(targetChatId)
    } else {
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === targetChatId
            ? { ...conv, messages: [...conv.messages, userMessage] }
            : conv,
        ),
      )
    }

    setOrbActivity('thinking')

    const controller = new AbortController()
    abortControllerRef.current = controller

    try {
      const response = await fetch(CHAT_API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
        }),
        signal: controller.signal,
      })

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`)
      }

      const data = await response.json()
      if (typeof data?.reply !== 'string' || data.reply.trim() === '') {
        throw new Error('Backend returned an empty or invalid reply.')
      }

      if (
        conversationIdRef.current !== currentConvId ||
        controller.signal.aborted
      ) {
        return
      }

      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }

      const fullReply = data.reply
      const assistantId = Date.now() + 1
      setOrbActivity('responding')
      setConversations((prev) =>
        prev.map((conv) =>
          conv.id === targetChatId
            ? {
                ...conv,
                messages: [
                  ...conv.messages,
                  { id: assistantId, role: 'assistant', content: '' },
                ],
              }
            : conv,
        ),
      )

      let cursor = 0
      const chunkSize = 6

      timersRef.current.streamInterval = setInterval(() => {
        if (conversationIdRef.current !== currentConvId) {
          clearPendingTimers()
          return
        }

        cursor = Math.min(cursor + chunkSize, fullReply.length)
        const nextSlice = fullReply.slice(0, cursor)

        setConversations((prev) =>
          prev.map((conv) =>
            conv.id === targetChatId
              ? {
                  ...conv,
                  messages: conv.messages.map((msg) =>
                    msg.id === assistantId ? { ...msg, content: nextSlice } : msg,
                  ),
                }
              : conv,
          ),
        )

        if (cursor >= fullReply.length) {
          clearPendingTimers()
          setOrbActivity('idle')
        }
      }, 32)
    } catch (error) {
      if (error?.name === 'AbortError' || controller.signal.aborted) {
        return
      }
      if (conversationIdRef.current !== currentConvId) {
        return
      }
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }

      const errorId = Date.now() + 1
      const errorMessage =
        error instanceof Error && error.message
          ? error.message
          : 'Unable to reach the backend server.'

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
                  },
                ],
              }
            : conv,
        ),
      )
      setOrbActivity('idle')
    }
  }

  const handleSelectChat = (chatId) => {
    if (chatId === activeChatId) return
    conversationIdRef.current += 1
    clearPendingTimers()
    setOrbActivity('idle')
    setActiveChatId(chatId)
  }

  const handleNewChat = () => {
    conversationIdRef.current += 1
    clearPendingTimers()
    setOrbActivity('idle')
    setActiveChatId(null)
  }

  const handleDeleteChat = (chatId) => {
    if (chatId === activeChatId) {
      conversationIdRef.current += 1
      clearPendingTimers()
      setOrbActivity('idle')
      setActiveChatId(null)
    }
    setConversations((prev) => prev.filter((conv) => conv.id !== chatId))
  }

  const handleRenameChat = (chatId, newTitle) => {
    const trimmed = newTitle.trim()
    if (!trimmed) return
    setConversations((prev) =>
      prev.map((conv) =>
        conv.id === chatId ? { ...conv, title: trimmed } : conv,
      ),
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
      />

      <main className="flex-1 min-w-0 h-full flex flex-col">
        <ChatArea
          messages={messages}
          onOpenMenu={() => setIsMobileMenuOpen(true)}
          activityState={orbActivity}
          onChangeActivityState={setOrbActivity}
        />
        <MessageInput onSend={handleSendMessage} />
      </main>
    </div>
  )
}

export default App
