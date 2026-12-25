import { useRef, useState } from 'react'

/**
 * Left navigation sidebar (~196px on desktop, slide-over drawer on mobile).
 */
export function Sidebar({
  isOpen = false,
  onClose,
  conversations = [],
  activeChatId = null,
  onSelectChat,
  onNewChat,
  onDeleteChat,
  onRenameChat,
  userEmail = '',
  onSignOut,
  onOpenMemory,
  onOpenDocuments,
}) {
  const [editingId, setEditingId] = useState(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const skipBlurCommitRef = useRef(false)

  const startEditing = (conversation) => {
    setConfirmDeleteId(null)
    skipBlurCommitRef.current = false
    setEditingId(conversation.id)
    setDraftTitle(conversation.title)
  }

  const commitRename = (chatId) => {
    if (skipBlurCommitRef.current) {
      skipBlurCommitRef.current = false
      return
    }
    const trimmed = draftTitle.trim()
    if (trimmed) {
      onRenameChat?.(chatId, trimmed)
    }
    setEditingId(null)
  }

  const cancelRename = () => {
    skipBlurCommitRef.current = true
    setEditingId(null)
  }

  const content = (
    <div className="w-[196px] h-full bg-[#050d20] border-r border-slate-800/60 flex flex-col justify-between select-none">
      {/* Top branding + New Chat */}
      <div className="p-3.5 flex flex-col gap-4 min-h-0 flex-1">
        <div className="flex items-center justify-between px-1 pt-0.5">
          <div className="flex items-center gap-2">
            <span className="h-2 w-2 rounded-full bg-[#12d9f5] shadow-[0_0_8px_#12d9f5]" />
            <span className="text-sm font-medium tracking-wider text-[#f2f6ff]">
              NEXUS AI
            </span>
          </div>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close navigation"
              className="md:hidden text-slate-400 hover:text-slate-100 p-1 rounded cursor-pointer"
            >
              ✕
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setConfirmDeleteId(null)
            setEditingId(null)
            onNewChat?.()
            onClose?.()
          }}
          className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-[#12d9f5]/35 bg-[#092136] px-3 py-2 text-xs font-medium text-[#d8f7ff] transition-colors hover:border-[#12d9f5]/65 hover:bg-[#0d2c47] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/50 cursor-pointer"
        >
          <span className="text-sm leading-none">+</span>
          <span>New Chat</span>
        </button>

        {/* Recent Chats */}
        <div className="flex flex-col gap-1.5 min-h-0 flex-1">
          <p className="px-1.5 text-[10px] font-medium uppercase tracking-widest text-[#6b7a99]">
            Recent Chats
          </p>
          <nav className="flex flex-col gap-0.5 overflow-y-auto pr-0.5">
            {conversations.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-[#6b7a99]">
                No conversations yet
              </p>
            ) : (
              conversations.map((conversation) => {
                const isSelected = activeChatId === conversation.id
                const isEditing = editingId === conversation.id
                const isConfirmingDelete = confirmDeleteId === conversation.id

                if (isEditing) {
                  return (
                    <div key={conversation.id} className="px-1 py-0.5">
                      <input
                        type="text"
                        autoFocus
                        value={draftTitle}
                        onChange={(event) => setDraftTitle(event.target.value)}
                        onBlur={() => commitRename(conversation.id)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            commitRename(conversation.id)
                          } else if (event.key === 'Escape') {
                            event.preventDefault()
                            cancelRename()
                          }
                        }}
                        aria-label="Rename conversation"
                        className="w-full rounded-md border border-[#12d9f5]/55 bg-[#071225] px-2 py-1 text-xs text-[#f2f6ff] focus:outline-none"
                      />
                    </div>
                  )
                }

                return (
                  <div
                    key={conversation.id}
                    className={`group flex items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors ${
                      isSelected
                        ? 'bg-slate-800/70 text-[#f2f6ff]'
                        : 'text-[#8d9bb5] hover:bg-slate-800/45 hover:text-[#f2f6ff]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null)
                        onSelectChat?.(conversation.id)
                        onClose?.()
                      }}
                      className="flex-1 min-w-0 text-left truncate py-0.5 focus:outline-none cursor-pointer"
                    >
                      {conversation.title}
                    </button>

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            setConfirmDeleteId(null)
                            onDeleteChat?.(conversation.id)
                          }}
                          aria-label="Confirm delete conversation"
                          title="Confirm delete"
                          className="rounded px-1.5 py-0.5 text-[10px] font-medium bg-rose-500/20 text-rose-300 border border-rose-400/40 hover:bg-rose-500/30 cursor-pointer"
                        >
                          Del
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            setConfirmDeleteId(null)
                          }}
                          aria-label="Cancel delete"
                          title="Cancel"
                          className="rounded px-1 py-0.5 text-[10px] text-[#8d9bb5] hover:text-[#f2f6ff] cursor-pointer"
                        >
                          ✕
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            startEditing(conversation)
                          }}
                          aria-label="Rename conversation"
                          title="Rename"
                          className="p-1 rounded text-[#8d9bb5] hover:text-[#12d9f5] cursor-pointer"
                        >
                          <svg
                            className="h-3 w-3"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M12 20h9" />
                            <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            setConfirmDeleteId(conversation.id)
                          }}
                          aria-label="Delete conversation"
                          title="Delete"
                          className="p-1 rounded text-[#8d9bb5] hover:text-rose-400 cursor-pointer"
                        >
                          <svg
                            className="h-3 w-3"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            aria-hidden="true"
                          >
                            <path d="M3 6h18" />
                            <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
                            <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
                          </svg>
                        </button>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </nav>
        </div>
      </div>

      {/* Bottom Documents + Memory + Settings + Profile */}
      <div className="p-3 border-t border-slate-800/60 flex flex-col gap-2">
        {onOpenDocuments && (
          <button
            type="button"
            onClick={() => {
              onOpenDocuments()
              onClose?.()
            }}
            className="w-full flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs text-[#8d9bb5] transition-colors hover:bg-slate-800/50 hover:text-[#12d9f5] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/40 cursor-pointer"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <path d="M14 2v6h6" />
              <path d="M16 13H8" />
              <path d="M16 17H8" />
            </svg>
            <span>Documents</span>
          </button>
        )}

        {onOpenMemory && (
          <button
            type="button"
            onClick={() => {
              onOpenMemory()
              onClose?.()
            }}
            className="w-full flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs text-[#8d9bb5] transition-colors hover:bg-slate-800/50 hover:text-[#12d9f5] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/40 cursor-pointer"
          >
            <svg
              className="h-3.5 w-3.5 shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3a6 6 0 0 0-6 6c0 2.2 1.2 4.1 3 5.2V17h6v-2.8c1.8-1.1 3-3 3-5.2a6 6 0 0 0-6-6Z" />
              <path d="M9 21h6" />
              <path d="M10 17v4" />
              <path d="M14 17v4" />
            </svg>
            <span>Memory</span>
          </button>
        )}

        <a
          href="https://github.com/jashwanthcheekoti-creator/AI_Chat_Bot/issues/new"
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => onClose?.()}
          className="w-full flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs text-[#8d9bb5] transition-colors hover:bg-slate-800/50 hover:text-[#f2f6ff] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/40 cursor-pointer"
        >
          <svg
            className="h-3.5 w-3.5 text-[#8d9bb5] shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span>Feedback</span>
        </a>

        <button
          type="button"
          className="w-full flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-xs text-[#8d9bb5] transition-colors hover:bg-slate-800/50 hover:text-[#f2f6ff] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/40 cursor-pointer"
        >
          <svg
            className="h-3.5 w-3.5 text-[#8d9bb5] shrink-0"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
          <span>Settings</span>
        </button>

        <div className="flex items-center gap-2.5 rounded-lg px-2.5 py-2 bg-[#071225] border border-slate-800/70">
          <div className="h-7 w-7 rounded-full bg-[#702bde]/25 border border-[#702bde]/50 flex items-center justify-center text-[11px] font-semibold text-indigo-200 shrink-0 uppercase">
            {userEmail ? userEmail.charAt(0) : 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p
              className="text-xs font-medium text-[#f2f6ff] truncate"
              title={userEmail || 'Workspace User'}
            >
              {userEmail || 'Workspace User'}
            </p>
            <p className="text-[10px] text-[#8d9bb5] truncate">Signed in</p>
          </div>
          {onSignOut && (
            <button
              type="button"
              onClick={() => {
                onSignOut()
                onClose?.()
              }}
              aria-label="Sign out"
              title="Sign out"
              className="shrink-0 p-1.5 rounded-md text-[#8d9bb5] hover:text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer"
            >
              <svg
                className="h-3.5 w-3.5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop fixed sidebar */}
      <aside className="hidden md:block shrink-0 h-full">{content}</aside>

      {/* Mobile slide-over drawer */}
      {isOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            onClick={onClose}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full">{content}</aside>
        </div>
      )}
    </>
  )
}

export default Sidebar
