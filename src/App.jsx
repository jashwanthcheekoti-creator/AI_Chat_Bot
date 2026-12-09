import { useState } from 'react'
import { Sidebar } from './components/Sidebar/Sidebar'
import { ChatArea } from './components/ChatArea/ChatArea'
import { MessageInput } from './components/MessageInput/MessageInput'
import './App.css'

/**
 * Main application shell.
 * Organizes the sidebar, mobile drawer, chat workspace, and message composer.
 */
function App() {
  const [messages, setMessages] = useState([])
  const [activeChat, setActiveChat] = useState(null)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [orbActivity, setOrbActivity] = useState('idle')

  const handleSendMessage = (content) => {
    setMessages((prev) => [
      ...prev,
      { id: Date.now(), role: 'user', content },
    ])
  }

  const handleNewChat = () => {
    setMessages([])
    setActiveChat(null)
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
