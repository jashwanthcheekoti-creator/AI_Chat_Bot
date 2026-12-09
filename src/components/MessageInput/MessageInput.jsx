import { useState } from 'react'

/**
 * Bottom message composer (~595px wide, ~46px tall on desktop).
 */
export function MessageInput({ value, onChange, onSend, disabled = false }) {
  const [internalText, setInternalText] = useState('')

  const isControlled = value !== undefined
  const text = isControlled ? value : internalText

  const handleChange = (event) => {
    const nextValue = event.target.value
    if (!isControlled) {
      setInternalText(nextValue)
    }
    onChange?.(nextValue)
  }

  const submitMessage = () => {
    if (disabled || !text.trim()) return
    onSend?.(text.trim())
    if (!isControlled) {
      setInternalText('')
    }
  }

  const handleSubmit = (event) => {
    event.preventDefault()
    submitMessage()
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      submitMessage()
    }
  }

  return (
    <div className="shrink-0 w-full px-4 sm:px-6 pb-5 pt-1">
      <form
        onSubmit={handleSubmit}
        className="max-w-[595px] w-full min-h-[46px] mx-auto flex items-center gap-2.5 rounded-xl border border-slate-700/50 bg-[#071225] px-3.5 py-1.5 transition-colors focus-within:border-[#12d9f5]/55"
      >
        <textarea
          rows={1}
          value={text}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder="Ask me anything..."
          aria-label="Message input"
          className="flex-1 resize-none bg-transparent text-sm text-[#f2f6ff] placeholder:text-[#8d9bb5]/75 focus:outline-none leading-5 max-h-28 py-1"
        />

        <button
          type="submit"
          disabled={disabled}
          aria-label="Send message"
          className="shrink-0 h-8 w-8 rounded-lg bg-[#0d2a42] border border-[#12d9f5]/35 text-[#12d9f5] flex items-center justify-center transition-colors hover:bg-[#123856] hover:border-[#12d9f5]/65 focus:outline-none focus:ring-1 focus:ring-[#12d9f5]/50 disabled:opacity-40 cursor-pointer"
        >
          <svg
            className="h-3.5 w-3.5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 19V5" />
            <path d="m5 12 7-7 7 7" />
          </svg>
        </button>
      </form>
    </div>
  )
}

export default MessageInput
