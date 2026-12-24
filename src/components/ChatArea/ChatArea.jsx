import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import rehypeHighlight from 'rehype-highlight'
import remarkGfm from 'remark-gfm'
import { AIOrb } from '../AIOrb/AIOrb'
import { CodeBlock } from './CodeBlock'
import { MessageImages } from './MessageImages'

const DEV_STATES = ['idle', 'thinking', 'responding']

function formatMessageTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  if (isToday) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  }
  return date.toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function CopyResponseButton({ text }) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
    }
  }, [])

  const handleCopy = async () => {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current)
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false)
        timerRef.current = null
      }, 1800)
    } catch {
      setCopied(false)
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={copied ? 'Copied response' : 'Copy response'}
      title={copied ? 'Copied!' : 'Copy'}
      className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] transition-colors cursor-pointer ${
        copied
          ? 'text-[#12d9f5] bg-[#092136]/80 border border-[#12d9f5]/35'
          : 'text-[#8d9bb5] hover:text-[#f2f6ff] hover:bg-slate-800/60 border border-transparent'
      }`}
    >
      {copied ? (
        <>
          <svg
            className="h-3 w-3"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M20 6 9 17l-5-5" />
          </svg>
          <span>Copied!</span>
        </>
      ) : (
        <>
          <svg
            className="h-3 w-3"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
            <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
          </svg>
          <span>Copy</span>
        </>
      )}
    </button>
  )
}

const MARKDOWN_COMPONENTS = {
  h1: ({ children }) => (
    <h1 className="text-lg font-semibold text-[#f2f6ff] mt-4 mb-2 first:mt-0">
      {children}
    </h1>
  ),
  h2: ({ children }) => (
    <h2 className="text-base font-semibold text-[#f2f6ff] mt-3.5 mb-1.5 first:mt-0">
      {children}
    </h2>
  ),
  h3: ({ children }) => (
    <h3 className="text-sm font-semibold text-[#f2f6ff] mt-3 mb-1.5 first:mt-0">
      {children}
    </h3>
  ),
  p: ({ children }) => (
    <p className="my-2.5 first:mt-0 last:mb-0 leading-relaxed text-[#f2f6ff]">
      {children}
    </p>
  ),
  strong: ({ children }) => (
    <strong className="font-semibold text-white">{children}</strong>
  ),
  em: ({ children }) => <em className="italic text-slate-200">{children}</em>,
  ul: ({ children }) => (
    <ul className="list-disc list-outside pl-6 my-3 first:mt-0 last:mb-0 space-y-1.5 text-[#f2f6ff] marker:text-[#8d9bb5]">
      {children}
    </ul>
  ),
  ol: ({ start, children }) => (
    <ol
      start={start}
      className="list-decimal list-outside pl-6 my-3 first:mt-0 last:mb-0 space-y-1.5 text-[#f2f6ff] marker:text-[#8d9bb5]"
    >
      {children}
    </ol>
  ),
  li: ({ children }) => (
    <li className="pl-1 leading-relaxed [&>ul]:mt-1.5 [&>ol]:mt-1.5 [&>p]:my-1">
      {children}
    </li>
  ),
  a: ({ href, children }) => (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-[#12d9f5] underline underline-offset-2 hover:text-cyan-300 transition-colors"
    >
      {children}
    </a>
  ),
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-[#12d9f5]/50 pl-3 my-3 first:mt-0 last:mb-0 text-[#8d9bb5] italic">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="max-w-full my-3 first:mt-0 last:mb-0 overflow-x-auto rounded-lg border border-slate-800/80">
      <table className="min-w-full border-collapse text-left text-xs">
        {children}
      </table>
    </div>
  ),
  thead: ({ children }) => (
    <thead className="bg-[#050d20] text-[#d8f7ff] border-b border-slate-800/80">
      {children}
    </thead>
  ),
  tbody: ({ children }) => (
    <tbody className="divide-y divide-slate-800/60">{children}</tbody>
  ),
  tr: ({ children }) => <tr>{children}</tr>,
  th: ({ children }) => (
    <th className="px-3 py-2 font-medium">{children}</th>
  ),
  td: ({ children }) => (
    <td className="px-3 py-2 text-slate-300">{children}</td>
  ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  code: ({ className, children }) => (
    <code
      className={`font-mono text-[12.5px] rounded bg-[#030816] px-1.5 py-0.5 border border-slate-800/80 text-[#7ff6ff] [pre_&]:bg-transparent [pre_&]:p-0 [pre_&]:border-0 [pre_&]:text-slate-200 [pre_&]:text-xs ${className ?? ''}`}
    >
      {children}
    </code>
  ),
}

/**
 * Main conversation region with compact header, centered 3D AI Orb welcome state,
 * and message list container for active conversations.
 */
export function ChatArea({
  messages = [],
  onOpenMenu,
  activityState = 'idle',
  onChangeActivityState,
  onRegenerate,
  onEditMessage,
  onRetry,
  speechSupported = false,
  speechStatus = 'idle',
  speakingMessageId = null,
  onSpeakMessage,
  onPauseSpeech,
  onResumeSpeech,
  onStopSpeech,
}) {
  const [disableBloom, setDisableBloom] = useState(false)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [editingMessageId, setEditingMessageId] = useState(null)
  const [editDraft, setEditDraft] = useState('')
  const messagesEndRef = useRef(null)
  const hasMessages = messages.length > 0
  const isGenerating = activityState !== 'idle'

  const startEditMessage = (message) => {
    if (isGenerating) return
    setEditingMessageId(message.id)
    setEditDraft(message.content)
  }

  const cancelEditMessage = () => {
    setEditingMessageId(null)
    setEditDraft('')
  }

  const commitEditMessage = (messageId) => {
    const trimmed = editDraft.trim()
    if (!trimmed) return
    setEditingMessageId(null)
    setEditDraft('')
    onEditMessage?.(messageId, trimmed)
  }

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
                {messages.map((message, index) => {
                  const isUser = message.role === 'user'
                  const isEditing = isUser && editingMessageId === message.id
                  const isErrorMsg =
                    !isUser &&
                    (message.isError ||
                      (typeof message.content === 'string' &&
                        message.content.startsWith('Error: ')))
                  const timestamp = formatMessageTime(message.createdAt)

                  return (
                    <div
                      key={message.id ?? index}
                      className={`group flex flex-col ${
                        isUser ? 'items-end ml-8' : 'items-start mr-8'
                      }`}
                    >
                      <div
                        className={`w-full rounded-xl border px-4 py-3 text-sm leading-relaxed ${
                          isUser
                            ? 'border-[#12d9f5]/30 bg-[#092136]/60 text-[#f2f6ff] whitespace-pre-wrap'
                            : isErrorMsg
                              ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
                              : 'border-slate-800/70 bg-[#071225] text-[#f2f6ff]'
                        }`}
                      >
                        {isEditing ? (
                          <div className="flex flex-col gap-2">
                            <textarea
                              rows={Math.min(
                                6,
                                Math.max(2, editDraft.split('\n').length),
                              )}
                              autoFocus
                              value={editDraft}
                              onChange={(event) =>
                                setEditDraft(event.target.value)
                              }
                              onKeyDown={(event) => {
                                if (event.key === 'Enter' && !event.shiftKey) {
                                  event.preventDefault()
                                  commitEditMessage(message.id)
                                } else if (event.key === 'Escape') {
                                  event.preventDefault()
                                  cancelEditMessage()
                                }
                              }}
                              aria-label="Edit message"
                              className="w-full resize-none rounded-lg border border-[#12d9f5]/45 bg-[#050d20] px-3 py-2 text-sm text-[#f2f6ff] focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/50"
                            />
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={cancelEditMessage}
                                className="rounded-md border border-slate-700/70 px-2.5 py-1 text-[11px] text-[#8d9bb5] hover:text-[#f2f6ff] hover:bg-slate-800/60 transition-colors cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={!editDraft.trim()}
                                onClick={() => commitEditMessage(message.id)}
                                className="rounded-md border border-[#12d9f5]/45 bg-[#092136] px-2.5 py-1 text-[11px] font-medium text-[#d8f7ff] hover:border-[#12d9f5]/75 hover:bg-[#0d2c47] disabled:opacity-40 transition-colors cursor-pointer"
                              >
                                Save & Send
                              </button>
                            </div>
                          </div>
                        ) : isUser ? (
                          <>
                            <MessageImages media={message.media} />
                            {message.content && (
                              <span>{message.content}</span>
                            )}
                          </>
                        ) : (
                          <>
                            {Array.isArray(message.toolEvents) &&
                              message.toolEvents.length > 0 && (
                                <div className="mb-2.5 flex flex-wrap gap-1.5">
                                  {message.toolEvents.map((tool) => (
                                    <span
                                      key={tool.id}
                                      title={tool.summary || tool.name}
                                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                                        tool.status === 'running'
                                          ? 'border-[#12d9f5]/40 bg-[#092136]/75 text-[#d8f7ff]'
                                          : tool.status === 'error'
                                            ? 'border-rose-500/40 bg-rose-950/35 text-rose-200'
                                            : 'border-slate-700/70 bg-[#050d20] text-[#8d9bb5]'
                                      }`}
                                    >
                                      <span
                                        className={`h-1.5 w-1.5 rounded-full ${
                                          tool.status === 'running'
                                            ? 'bg-[#12d9f5] animate-pulse'
                                            : tool.status === 'error'
                                              ? 'bg-rose-400'
                                              : 'bg-emerald-400'
                                        }`}
                                      />
                                      <span>{tool.name}</span>
                                      <span className="opacity-70">
                                        {tool.status === 'running'
                                          ? 'running'
                                          : tool.status === 'error'
                                            ? 'failed'
                                            : 'done'}
                                      </span>
                                    </span>
                                  ))}
                                </div>
                              )}
                            {message.content && (
                              <ReactMarkdown
                                remarkPlugins={[remarkGfm]}
                                rehypePlugins={[rehypeHighlight]}
                                components={MARKDOWN_COMPONENTS}
                              >
                                {message.content}
                              </ReactMarkdown>
                            )}
                            {Array.isArray(message.sources) &&
                              message.sources.length > 0 && (
                                <div className="mt-3 pt-2.5 border-t border-slate-800/70">
                                  <p className="text-[10px] font-medium uppercase tracking-wider text-[#6b7a99] mb-1.5">
                                    Sources
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {message.sources.map((src) => {
                                      let hostname
                                      try {
                                        hostname = new URL(src.url).hostname.replace(/^www\./, '')
                                      } catch {
                                        hostname = ''
                                      }
                                      return (
                                        <a
                                          key={src.url}
                                          href={src.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          title={src.title || src.url}
                                          className="inline-flex items-center gap-1.5 max-w-[260px] rounded-lg border border-slate-800/80 bg-[#050d20] px-2.5 py-1 text-[11px] text-[#8d9bb5] hover:border-[#12d9f5]/45 hover:text-[#d8f7ff] transition-colors"
                                        >
                                          <span className="h-1.5 w-1.5 rounded-full bg-[#12d9f5]/80 shrink-0" />
                                          <span className="truncate">
                                            {src.title || hostname || src.url}
                                          </span>
                                        </a>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}
                            {Array.isArray(message.documentSources) &&
                              message.documentSources.length > 0 && (
                                <div className="mt-3 pt-2.5 border-t border-slate-800/70">
                                  <p className="text-[10px] font-medium uppercase tracking-wider text-[#6b7a99] mb-1.5">
                                    Documents
                                  </p>
                                  <div className="flex flex-wrap gap-1.5">
                                    {message.documentSources.map((doc) => {
                                      const key = `${doc.document_id}:${doc.chunk_index}:${doc.page_number ?? 'na'}`
                                      return (
                                        <span
                                          key={key}
                                          title={`${doc.filename}${doc.page_number ? ` — Page ${doc.page_number}` : ''} (Chunk ${doc.chunk_index + 1})`}
                                          className="inline-flex items-center gap-1.5 max-w-[280px] rounded-lg border border-[#702bde]/40 bg-[#120d26]/70 px-2.5 py-1 text-[11px] text-indigo-200"
                                        >
                                          <svg
                                            className="h-3 w-3 shrink-0 text-indigo-300"
                                            viewBox="0 0 24 24"
                                            fill="none"
                                            stroke="currentColor"
                                            strokeWidth="1.9"
                                            strokeLinecap="round"
                                            strokeLinejoin="round"
                                            aria-hidden="true"
                                          >
                                            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                                            <path d="M14 2v6h6" />
                                          </svg>
                                          <span className="truncate">
                                            {doc.filename}
                                          </span>
                                          <span className="shrink-0 text-[10px] text-indigo-300/80 tabular-nums">
                                            {doc.page_number
                                              ? `p.${doc.page_number} · c${doc.chunk_index + 1}`
                                              : `c${doc.chunk_index + 1}`}
                                          </span>
                                        </span>
                                      )
                                    })}
                                  </div>
                                </div>
                              )}
                          </>
                        )}
                      </div>

                      {!isEditing && (
                        <div
                          className={`mt-1 px-1 flex items-center gap-1.5 text-[11px] text-[#6b7a99] ${
                            isUser ? 'flex-row-reverse' : 'flex-row'
                          }`}
                        >
                          {timestamp && (
                            <span className="tabular-nums">{timestamp}</span>
                          )}

                          {!isUser && message.stopped && (
                            <span className="rounded border border-slate-700/70 bg-[#050d20] px-1.5 py-0.5 text-[10px] text-[#8d9bb5]">
                              Stopped
                            </span>
                          )}

                          {isUser ? (
                            onEditMessage && (
                              <button
                                type="button"
                                disabled={isGenerating}
                                onClick={() => startEditMessage(message)}
                                aria-label="Edit message"
                                title="Edit message"
                                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#8d9bb5] hover:text-[#12d9f5] hover:bg-slate-800/60 opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all disabled:opacity-30 cursor-pointer"
                              >
                                <svg
                                  className="h-3 w-3"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.9"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  aria-hidden="true"
                                >
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                                <span>Edit</span>
                              </button>
                            )
                          ) : (
                            <div className="flex items-center gap-1">
                              {!isErrorMsg && (
                                <CopyResponseButton text={message.content} />
                              )}
                              {!isErrorMsg &&
                                speechSupported &&
                                message.content &&
                                (() => {
                                  const isThisSpeaking =
                                    speakingMessageId === message.id &&
                                    speechStatus === 'speaking'
                                  const isThisPaused =
                                    speakingMessageId === message.id &&
                                    speechStatus === 'paused'

                                  if (isThisSpeaking || isThisPaused) {
                                    return (
                                      <>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            isThisPaused
                                              ? onResumeSpeech?.()
                                              : onPauseSpeech?.()
                                          }
                                          aria-label={
                                            isThisPaused
                                              ? 'Resume speaking'
                                              : 'Pause speaking'
                                          }
                                          title={
                                            isThisPaused ? 'Resume' : 'Pause'
                                          }
                                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#12d9f5] bg-[#092136]/80 border border-[#12d9f5]/35 hover:border-[#12d9f5]/60 transition-colors cursor-pointer"
                                        >
                                          {isThisPaused ? (
                                            <>
                                              <svg
                                                className="h-3 w-3"
                                                viewBox="0 0 24 24"
                                                fill="currentColor"
                                                aria-hidden="true"
                                              >
                                                <polygon points="6 4 20 12 6 20 6 4" />
                                              </svg>
                                              <span>Resume</span>
                                            </>
                                          ) : (
                                            <>
                                              <span className="h-1.5 w-1.5 rounded-full bg-[#12d9f5] animate-pulse" />
                                              <span>Pause</span>
                                            </>
                                          )}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => onStopSpeech?.()}
                                          aria-label="Stop speaking"
                                          title="Stop speaking"
                                          className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-rose-300 bg-rose-500/15 border border-rose-400/35 hover:bg-rose-500/25 transition-colors cursor-pointer"
                                        >
                                          <svg
                                            className="h-2.5 w-2.5"
                                            viewBox="0 0 24 24"
                                            fill="currentColor"
                                            aria-hidden="true"
                                          >
                                            <rect x="5" y="5" width="14" height="14" rx="2" />
                                          </svg>
                                          <span>Stop</span>
                                        </button>
                                      </>
                                    )
                                  }

                                  return (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSpeakMessage?.(
                                          message.content,
                                          message.id,
                                        )
                                      }
                                      aria-label="Speak response"
                                      title="Speak"
                                      className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#8d9bb5] hover:text-[#12d9f5] hover:bg-slate-800/60 border border-transparent transition-colors cursor-pointer"
                                    >
                                      <svg
                                        className="h-3 w-3"
                                        viewBox="0 0 24 24"
                                        fill="none"
                                        stroke="currentColor"
                                        strokeWidth="1.9"
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        aria-hidden="true"
                                      >
                                        <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                                        <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                                        <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
                                      </svg>
                                      <span>Speak</span>
                                    </button>
                                  )
                                })()}
                              {isErrorMsg && onRetry && (
                                <button
                                  type="button"
                                  disabled={isGenerating}
                                  onClick={() => onRetry(message.id)}
                                  aria-label="Retry response"
                                  title="Retry"
                                  className="inline-flex items-center gap-1 rounded-md border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-[11px] text-rose-200 hover:bg-rose-500/25 disabled:opacity-40 transition-colors cursor-pointer"
                                >
                                  Retry
                                </button>
                              )}
                              {onRegenerate && (
                                <button
                                  type="button"
                                  disabled={isGenerating}
                                  onClick={() => onRegenerate(message.id)}
                                  aria-label="Regenerate response"
                                  title="Regenerate"
                                  className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-[#8d9bb5] hover:text-[#12d9f5] hover:bg-slate-800/60 border border-transparent disabled:opacity-35 transition-colors cursor-pointer"
                                >
                                  <svg
                                    className="h-3 w-3"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.9"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    aria-hidden="true"
                                  >
                                    <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
                                    <path d="M21 3v5h-5" />
                                  </svg>
                                  <span>Regenerate</span>
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}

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
