import { AIOrb } from '../AIOrb/AIOrb'

const DEV_STATES = ['idle', 'thinking', 'responding']

/**
 * Main conversation region with compact header, centered 3D AI Orb welcome state,
 * and message list container for active conversations.
 */
export function ChatArea({
  messages = [],
  onOpenMenu,
  activityState = 'idle',
  onChangeActivityState,
}) {
  const hasMessages = messages.length > 0

  return (
    <section className="relative flex-1 min-h-0 flex flex-col">
      {/* Compact ~50px top header */}
      <header className="h-[50px] shrink-0 px-4 sm:px-6 bg-[#050b19] border-b border-slate-800/50 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onOpenMenu}
            aria-label="Open navigation"
            className="md:hidden inline-flex items-center justify-center h-8 w-8 rounded-lg border border-slate-800 text-[#8d9bb5] hover:bg-slate-800/60 hover:text-[#f2f6ff] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/50 cursor-pointer"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>

          <span className="text-xs sm:text-sm font-medium tracking-wide text-[#f2f6ff]">
            NEXUS AI
          </span>
        </div>

        <span className="text-[11px] text-[#8d9bb5] border border-slate-800/80 bg-[#071225] rounded-full px-2.5 py-0.5">
          Workspace
        </span>
      </header>

      {/* Temporary development-only activity state test controls */}
      {import.meta.env.DEV && !hasMessages && onChangeActivityState && (
        <div className="absolute top-[62px] right-4 z-20 flex items-center gap-1 rounded-lg border border-slate-800/80 bg-[#050d20]/90 p-1 backdrop-blur-sm">
          {DEV_STATES.map((state) => {
            const active = activityState === state
            return (
              <button
                key={state}
                type="button"
                onClick={() => onChangeActivityState(state)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium capitalize transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#12d9f5]/20 text-[#12d9f5] border border-[#12d9f5]/40'
                    : 'text-[#8d9bb5] hover:text-[#f2f6ff] hover:bg-slate-800/50 border border-transparent'
                }`}
              >
                {state}
              </button>
            )
          })}
        </div>
      )}

      {/* Main content area */}
      {!hasMessages ? (
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center px-4 pt-0 pb-3 text-center">
          {/* Wide borderless stage (~620px desktop) for ~367px sphere + unclipped vertical tendrils */}
          <div className="w-full max-w-[1060px] h-[300px] sm:h-[440px] md:h-[620px] max-h-[72vh] shrink-0">
            <AIOrb quality="high" activityState={activityState} />
          </div>

          <div className="mt-0.5 max-w-md space-y-1">
            <h1 className="text-2xl sm:text-[29px] font-medium tracking-tight text-[#f2f6ff]">
              What can I help with?
            </h1>
            <p className="text-sm sm:text-base text-[#8d9bb5]">
              Your intelligent workspace starts here.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-[595px] mx-auto space-y-3">
            {messages.map((message, index) => (
              <div
                key={message.id ?? index}
                className={`rounded-xl border px-4 py-3 text-sm ${
                  message.role === 'user'
                    ? 'border-[#12d9f5]/30 bg-[#092136]/60 text-[#f2f6ff] ml-8'
                    : 'border-slate-800/70 bg-[#071225] text-[#f2f6ff] mr-8'
                }`}
              >
                {message.content}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}

export default ChatArea
