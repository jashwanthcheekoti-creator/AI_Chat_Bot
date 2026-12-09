import { useEffect, useRef, useState } from 'react'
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
  const [disableBloom, setDisableBloom] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const messagesEndRef = useRef(null)
  const hasMessages = messages.length > 0

  useEffect(() => {
    if (!hasMessages) return
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, activityState, hasMessages])

  useEffect(() => {
    if (!isFullscreen) return
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setIsFullscreen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isFullscreen])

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

      {/* Temporary development-only activity state test controls (top-left, separate from expand button) */}
      {import.meta.env.DEV && !hasMessages && onChangeActivityState && (
        <div className="absolute top-[62px] left-4 z-20 flex flex-wrap items-center gap-1 rounded-lg border border-slate-800/80 bg-[#050d20]/90 p-1 backdrop-blur-sm">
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
          <span className="h-3.5 w-px bg-slate-700/70 mx-0.5" />
          <button
            type="button"
            onClick={() => setDisableBloom((prev) => !prev)}
            className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
              !disableBloom
                ? 'bg-[#12d9f5]/20 text-[#12d9f5] border border-[#12d9f5]/40'
                : 'bg-rose-500/15 text-rose-300 border border-rose-400/35'
            }`}
          >
            Bloom: {disableBloom ? 'OFF' : 'ON'}
          </button>
        </div>
      )}

      {/* Main content area — single persistent AIOrb across welcome, conversation, and fullscreen */}
      <div
        className={
          hasMessages
            ? 'flex-1 min-h-0 flex flex-col items-center'
            : 'flex-1 min-h-0 flex flex-col items-center justify-center px-4 pt-0 pb-3 text-center'
        }
      >
        <div
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 w-screen h-screen bg-[#020611] flex items-center justify-center transition-all duration-[380ms] ease-out'
              : hasMessages
                ? 'relative w-full max-w-[595px] h-[116px] sm:h-[136px] md:h-[152px] mx-auto shrink-0 flex items-center justify-center transition-all duration-[380ms] ease-out'
                : 'relative w-full max-w-[1060px] h-[300px] sm:h-[440px] md:h-[620px] max-h-[72vh] shrink-0 flex items-center justify-center transition-all duration-[380ms] ease-out'
          }
          style={
            hasMessages && !isFullscreen
              ? {
                  background:
                    'radial-gradient(ellipse 65% 85% at 50% 48%, rgba(12, 34, 78, 0.22) 0%, rgba(2, 6, 17, 0) 72%)',
                }
              : undefined
          }
        >
          <AIOrb
            quality="high"
            activityState={activityState}
            disableBloom={disableBloom}
            isFullscreen={isFullscreen}
          />

          {!isFullscreen ? (
            <button
              type="button"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => setIsFullscreen(true)}
              aria-label="Expand orb to fullscreen"
              title="Expand to fullscreen"
              className="absolute top-3 right-3 z-30 pointer-events-auto inline-flex items-center justify-center h-9 w-9 rounded-lg border border-[#12d9f5]/40 bg-[#071225]/85 text-[#d8f7ff] backdrop-blur-xs transition-colors hover:border-[#12d9f5]/75 hover:bg-[#0b1f3d]/90 hover:text-[#12d9f5] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/60 cursor-pointer"
            >
              <svg
                className="h-4 w-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M15 3h6v6" />
                <path d="M9 21H3v-6" />
                <path d="M21 3l-7 7" />
                <path d="M3 21l7-7" />
              </svg>
            </button>
          ) : (
            <div className="fixed top-4 right-4 z-[60] pointer-events-auto flex items-center gap-2.5">
              <span className="hidden sm:inline-flex items-center rounded-md border border-slate-800/80 bg-[#050d20]/80 px-2 py-1 text-[11px] text-[#8d9bb5] backdrop-blur-xs">
                Esc
              </span>
              <button
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation()
                  setIsFullscreen(false)
                }}
                aria-label="Close fullscreen orb"
                title="Close (Esc)"
                className="inline-flex items-center justify-center h-9 w-9 rounded-lg border border-slate-700/80 bg-[#050d20]/85 text-[#f2f6ff] backdrop-blur-xs transition-colors hover:border-[#12d9f5]/60 hover:text-[#12d9f5] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/50 cursor-pointer"
              >
                <svg
                  className="h-4 w-4"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              </button>
            </div>
          )}
        </div>

        {!hasMessages ? (
          <div className="mt-0.5 max-w-md space-y-1">
            <h1 className="text-2xl sm:text-[29px] font-medium tracking-tight text-[#f2f6ff]">
              What can I help with?
            </h1>
            <p className="text-sm sm:text-base text-[#8d9bb5]">
              Your intelligent workspace starts here.
            </p>
          </div>
        ) : (
          <>
            {/* Refined compact activity status pill directly beneath the orb */}
            <div className="shrink-0 -mt-1 mb-2 flex items-center justify-center select-none">
              <div
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 backdrop-blur-xs transition-all duration-300 ${
                  activityState === 'idle'
                    ? 'border-slate-800/80 bg-[#071225]/75 text-[#8d9bb5]'
                    : 'border-[#12d9f5]/35 bg-[#092136]/75 text-[#d8f7ff]'
                }`}
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full transition-all duration-300 ${
                    activityState === 'thinking'
                      ? 'bg-[#12d9f5] shadow-[0_0_6px_#12d9f5] animate-pulse'
                      : activityState === 'responding'
                        ? 'bg-[#12d9f5] shadow-[0_0_8px_#12d9f5]'
                        : 'bg-[#6b7a99]'
                  }`}
                />
                <span className="text-[10px] font-medium uppercase tracking-[0.18em]">
                  {activityState}
                </span>
              </div>
            </div>

            <div className="w-full flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 pt-1 pb-4">
              <div className="max-w-[595px] mx-auto space-y-3">
                {messages.map((message, index) => (
                  <div
                    key={message.id ?? index}
                    className={`rounded-xl border px-4 py-3 text-sm whitespace-pre-wrap leading-relaxed ${
                      message.role === 'user'
                        ? 'border-[#12d9f5]/30 bg-[#092136]/60 text-[#f2f6ff] ml-8'
                        : 'border-slate-800/70 bg-[#071225] text-[#f2f6ff] mr-8'
                    }`}
                  >
                    {message.content}
                  </div>
                ))}

                {activityState === 'thinking' && (
                  <div className="rounded-xl border border-slate-800/70 bg-[#071225] text-[#8d9bb5] mr-8 px-4 py-3 text-sm inline-flex items-center gap-2">
                    <span className="h-2 w-2 rounded-full bg-[#12d9f5] animate-pulse" />
                    <span>NEXUS AI is thinking...</span>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

export default ChatArea
