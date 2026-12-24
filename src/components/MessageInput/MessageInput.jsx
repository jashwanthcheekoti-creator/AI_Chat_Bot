import { useRef, useState } from 'react'
import { ALLOWED_DOCUMENT_ACCEPT } from '../../lib/documents'

/**
 * Bottom message composer (~595px wide, ~46px tall on desktop).
 */
export function MessageInput({
  value,
  onChange,
  onSend,
  onStop,
  isGenerating = false,
  disabled = false,
  attachments = [],
  uploadingFiles = [],
  uploadError = '',
  onUploadFiles,
  onRemoveAttachment,
  onDismissUploadError,
}) {
  const [internalText, setInternalText] = useState('')
  const fileInputRef = useRef(null)

  const isControlled = value !== undefined
  const text = isControlled ? value : internalText
  const isUploading = uploadingFiles.length > 0

  const handleChange = (event) => {
    const nextValue = event.target.value
    if (!isControlled) {
      setInternalText(nextValue)
    }
    onChange?.(nextValue)
  }

  const handleFileChange = (event) => {
    const selected = Array.from(event.target.files || [])
    event.target.value = ''
    if (selected.length > 0) {
      onUploadFiles?.(selected)
    }
  }

  const submitMessage = () => {
    if (disabled || isGenerating || isUploading || !text.trim()) return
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
      {(uploadError || attachments.length > 0 || uploadingFiles.length > 0) && (
        <div className="max-w-[595px] w-full mx-auto mb-2 space-y-1.5">
          {uploadError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-1.5 text-[11px] text-rose-200"
            >
              <span className="truncate">{uploadError}</span>
              {onDismissUploadError && (
                <button
                  type="button"
                  onClick={onDismissUploadError}
                  aria-label="Dismiss upload error"
                  className="shrink-0 text-rose-200/80 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          )}

          {(attachments.length > 0 || uploadingFiles.length > 0) && (
            <div className="flex flex-wrap gap-1.5">
              {attachments.map((doc) => (
                <span
                  key={doc.id}
                  className="inline-flex items-center gap-1.5 max-w-[220px] rounded-lg border border-[#12d9f5]/35 bg-[#092136]/75 px-2 py-1 text-[11px] text-[#d8f7ff]"
                >
                  <svg
                    className="h-3 w-3 shrink-0 text-[#12d9f5]"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <path d="M14 2v6h6" />
                  </svg>
                  <span className="truncate" title={doc.filename}>
                    {doc.filename}
                  </span>
                  {onRemoveAttachment && (
                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(doc.id)}
                      aria-label={`Remove ${doc.filename}`}
                      className="shrink-0 text-[#8d9bb5] hover:text-white cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </span>
              ))}

              {uploadingFiles.map((name, idx) => (
                <span
                  key={`${name}-${idx}`}
                  className="inline-flex items-center gap-1.5 max-w-[220px] rounded-lg border border-slate-700/70 bg-[#071225] px-2 py-1 text-[11px] text-[#8d9bb5]"
                >
                  <span className="h-1.5 w-1.5 rounded-full bg-[#12d9f5] animate-pulse shrink-0" />
                  <span className="truncate">Uploading {name}...</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="max-w-[595px] w-full min-h-[46px] mx-auto flex items-center gap-2 rounded-xl border border-slate-700/50 bg-[#071225] px-3 py-1.5 transition-colors focus-within:border-[#12d9f5]/55"
      >
        {onUploadFiles && (
          <>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept={ALLOWED_DOCUMENT_ACCEPT}
              onChange={handleFileChange}
              className="hidden"
              aria-label="Attach documents"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled || isUploading}
              aria-label="Attach document"
              title="Attach PDF, TXT, MD, CSV, or JSON"
              className="shrink-0 h-8 w-8 rounded-lg text-[#8d9bb5] hover:text-[#12d9f5] hover:bg-slate-800/55 flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer"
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
                <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
              </svg>
            </button>
          </>
        )}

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

        {isGenerating ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop generating"
            title="Stop generating"
            className="shrink-0 h-8 w-8 rounded-lg bg-rose-500/15 border border-rose-400/45 text-rose-300 flex items-center justify-center transition-colors hover:bg-rose-500/25 hover:border-rose-400/75 focus:outline-none focus:ring-1 focus:ring-rose-400/50 cursor-pointer"
          >
            <svg
              className="h-3 w-3"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            >
              <rect x="5" y="5" width="14" height="14" rx="2" />
            </svg>
          </button>
        ) : (
          <button
            type="submit"
            disabled={disabled || isUploading || !text.trim()}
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
        )}
      </form>
    </div>
  )
}

export default MessageInput
