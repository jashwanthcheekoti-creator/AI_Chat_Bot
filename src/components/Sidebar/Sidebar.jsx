const PLACEHOLDER_CHATS = [
  'System Architecture Review',
  '3D Shader Optimization',
  'React Component Patterns',
  'API Design & Contracts',
]

/**
 * Left navigation sidebar (~196px on desktop, slide-over drawer on mobile).
 */
export function Sidebar({
  isOpen = false,
  onClose,
  activeChat = null,
  onSelectChat,
  onNewChat,
}) {
  const content = (
    <div className="w-[196px] h-full bg-[#050d20] border-r border-slate-800/60 flex flex-col justify-between select-none">
      {/* Top branding + New Chat */}
      <div className="p-3.5 flex flex-col gap-4 min-h-0">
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
            onNewChat?.()
            onClose?.()
          }}
          className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-[#12d9f5]/35 bg-[#092136] px-3 py-2 text-xs font-medium text-[#d8f7ff] transition-colors hover:border-[#12d9f5]/65 hover:bg-[#0d2c47] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/50 cursor-pointer"
        >
          <span className="text-sm leading-none">+</span>
          <span>New Chat</span>
        </button>

        {/* Recent Chats */}
        <div className="flex flex-col gap-1.5 min-h-0">
          <p className="px-1.5 text-[10px] font-medium uppercase tracking-widest text-[#6b7a99]">
            Recent Chats
          </p>
          <nav className="flex flex-col gap-0.5 overflow-y-auto">
            {PLACEHOLDER_CHATS.map((title) => {
              const isSelected = activeChat === title
              return (
                <button
                  key={title}
                  type="button"
                  onClick={() => {
                    onSelectChat?.(title)
                    onClose?.()
                  }}
                  className={`w-full text-left truncate rounded-md px-2.5 py-1.5 text-xs transition-colors focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/40 cursor-pointer ${
                    isSelected
                      ? 'bg-slate-800/70 text-[#f2f6ff]'
                      : 'text-[#8d9bb5] hover:bg-slate-800/45 hover:text-[#f2f6ff]'
                  }`}
                >
                  {title}
                </button>
              )
            })}
          </nav>
        </div>
      </div>

      {/* Bottom Settings + Profile */}
      <div className="p-3 border-t border-slate-800/60 flex flex-col gap-2">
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
          <div className="h-7 w-7 rounded-full bg-[#702bde]/25 border border-[#702bde]/50 flex items-center justify-center text-[11px] font-semibold text-indigo-200 shrink-0">
            U
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#f2f6ff] truncate">
              Workspace User
            </p>
            <p className="text-[10px] text-[#8d9bb5] truncate">Pro Plan</p>
          </div>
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
