import { useCallback, useEffect, useRef, useState } from 'react'
import { Sidebar } from './components/Sidebar/Sidebar'
import { ChatArea } from './components/ChatArea/ChatArea'
import { MessageInput } from './components/MessageInput/MessageInput'
import { generateMockResponse } from './utils/mockResponses'
import './App.css'

/**
 * Main application shell.
 * Owns conversation messages, orb activity state, and simulated streaming lifecycle.
 */
function App() {
  const [messages, setMessages] = useState([])
  const [activeChat, setActiveChat] = useState(null)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [orbActivity, setOrbActivity] = useState('idle')

  const timersRef = useRef({ thinkTimeout: null, streamInterval: null })
  const conversationIdRef = useRef(0)

  const clearPendingTimers = useCallback(() => {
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

  const handleSendMessage = (rawContent) => {
    const content = rawContent.trim()
    if (!content || orbActivity !== 'idle') return

    clearPendingTimers()
    const currentConvId = conversationIdRef.current
    const userMessage = { id: Date.now(), role: 'user', content }
    const fullReply = generateMockResponse(content)

    setMessages((prev) => [...prev, userMessage])
    setOrbActivity('thinking')

    timersRef.current.thinkTimeout = setTimeout(() => {
      timersRef.current.thinkTimeout = null
      if (conversationIdRef.current !== currentConvId) return

      const assistantId = Date.now() + 1
      setOrbActivity('responding')
      setMessages((prev) => [
        ...prev,
        { id: assistantId, role: 'assistant', content: '' },
      ])

      let cursor = 0
      const chunkSize = 6

      timersRef.current.streamInterval = setInterval(() => {
        if (conversationIdRef.current !== currentConvId) {
          clearPendingTimers()
          return
        }

        cursor = Math.min(cursor + chunkSize, fullReply.length)
        const nextSlice = fullReply.slice(0, cursor)

        setMessages((prev) =>
          prev.map((msg) =>
            msg.id === assistantId ? { ...msg, content: nextSlice } : msg,
          ),
        )

        if (cursor >= fullReply.length) {
          clearPendingTimers()
          setOrbActivity('idle')
        }
      }, 32)
    }, 750)
  }

  const handleNewChat = () => {
    conversationIdRef.current += 1
    clearPendingTimers()
    setMessages([])
    setActiveChat(null)
    setOrbActivity('idle')
  }

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#020611] text-[#f2f6ff] flex">
      <Sidebar
        isOpen={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        activeChat={activeChat}
        onSelectChat={setActiveChat}
        onNewChat={handleNewChat}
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
