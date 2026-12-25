import { useRef, useState } from 'react'
import { formatRecordingTime } from '../../lib/audio'
import { ALLOWED_DOCUMENT_ACCEPT } from '../../lib/documents'
import { ALLOWED_IMAGE_ACCEPT } from '../../lib/media'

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
  imageAttachments = [],
  uploadingImages = [],
  imageUploadError = '',
  onUploadImages,
  onRemoveImage,
  onDismissImageError,
  voiceStatus = 'idle',
  voiceElapsedSeconds = 0,
  voiceMaxSeconds = 120,
  voiceError = '',
  onStartVoice,
  onStopVoice,
  onCancelVoice,
  onDismissVoiceError,
}) {
  const [internalText, setInternalText] = useState('')
  const fileInputRef = useRef(null)
  const imageInputRef = useRef(null)

  const isControlled = value !== undefined
  const text = isControlled ? value : internalText
  const isUploading = uploadingFiles.length > 0 || uploadingImages.length > 0
  const isVoiceBusy = voiceStatus === 'recording' || voiceStatus === 'transcribing'
  const canSend =
    !disabled &&
    !isGenerating &&
    !isUploading &&
    !isVoiceBusy &&
    (Boolean(text.trim()) || imageAttachments.length > 0)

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

  const handleImageChange = (event) => {
    const selected = Array.from(event.target.files || [])
    event.target.value = ''
    if (selected.length > 0) {
      onUploadImages?.(selected)
    }
  }

  const submitMessage = () => {
    if (!canSend) return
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

  const hasAttachmentsBanner =
    uploadError ||
    imageUploadError ||
    voiceError ||
    voiceStatus === 'recording' ||
    voiceStatus === 'transcribing' ||
    attachments.length > 0 ||
    uploadingFiles.length > 0 ||
    imageAttachments.length > 0 ||
    uploadingImages.length > 0

  return (
    <div className="shrink-0 w-full px-4 sm:px-6 pb-5 pt-1">
      {hasAttachmentsBanner && (
        <div className="max-w-[595px] w-full mx-auto mb-2 space-y-1.5">
          {voiceError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-1.5 text-[11px] text-rose-200"
            >
              <span className="truncate">{voiceError}</span>
              {onDismissVoiceError && (
                <button
                  type="button"
                  onClick={onDismissVoiceError}
                  aria-label="Dismiss voice error"
                  className="shrink-0 text-rose-200/80 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          )}

          {voiceStatus === 'recording' && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-[#1a0d16]/85 px-3 py-1.5 text-[11px] text-rose-100"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                <span className="font-medium">Recording</span>
                <span className="tabular-nums text-rose-200/90">
                  {formatRecordingTime(voiceElapsedSeconds)} / {formatRecordingTime(voiceMaxSeconds)}
                </span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onStopVoice}
                  aria-label="Stop and transcribe recording"
                  className="rounded-md border border-[#12d9f5]/45 bg-[#092136] px-2 py-0.5 text-[10px] font-medium text-[#d8f7ff] hover:border-[#12d9f5]/75 hover:bg-[#0d2c47] cursor-pointer"
                >
                  Stop
                </button>
                <button
                  type="button"
                  onClick={onCancelVoice}
                  aria-label="Cancel recording"
                  className="rounded-md border border-slate-700/70 px-2 py-0.5 text-[10px] text-[#8d9bb5] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {voiceStatus === 'transcribing' && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center justify-between gap-2 rounded-lg border border-[#12d9f5]/35 bg-[#092136]/80 px-3 py-1.5 text-[11px] text-[#d8f7ff]"
            >
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full bg-[#12d9f5] animate-pulse shrink-0" />
                <span>Transcribing audio...</span>
              </div>
              {onCancelVoice && (
                <button
                  type="button"
                  onClick={onCancelVoice}
                  aria-label="Cancel transcription"
                  className="rounded-md border border-slate-700/70 px-2 py-0.5 text-[10px] text-[#8d9bb5] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>
          )}

          {imageUploadError && (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-1.5 text-[11px] text-rose-200"
            >
              <span className="truncate">{imageUploadError}</span>
              {onDismissImageError && (
                <button
                  type="button"
                  onClick={onDismissImageError}
                  aria-label="Dismiss image upload error"
                  className="shrink-0 text-rose-200/80 hover:text-white cursor-pointer"
                >
                  ✕
                </button>
              )}
            </div>
          )}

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

          {(imageAttachments.length > 0 || uploadingImages.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {imageAttachments.map((img) => (
                <div
                  key={img.id}
                  className="relative h-14 w-14 overflow-hidden rounded-lg border border-[#12d9f5]/40 bg-[#050d20]"
                  title={img.filename}
                >
                  {img.previewUrl && (
                    <img
                      src={img.previewUrl}
                      alt={img.filename}
                      className="h-full w-full object-cover"
                    />
                  )}
                  {onRemoveImage && (
                    <button
                      type="button"
                      onClick={() => onRemoveImage(img.id)}
                      aria-label={`Remove ${img.filename}`}
                      className="absolute top-0.5 right-0.5 h-4 w-4 rounded-full bg-black/75 text-[9px] text-slate-200 hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      ✕
                    </button>
                  )}
                </div>
              ))}

              {uploadingImages.map((item) => (
                <div
                  key={item.tempId}
                  className="relative h-14 w-14 overflow-hidden rounded-lg border border-slate-700/70 bg-[#071225]"
                  title={`Uploading ${item.name}...`}
                >
                  {item.previewUrl && (
                    <img
                      src={item.previewUrl}
                      alt={item.name}
                      className="h-full w-full object-cover opacity-40"
                    />
                  )}
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#12d9f5] animate-pulse" />
                  </span>
                </div>
              ))}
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
              id="nexus-document-upload"
              name="documents"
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

        {onUploadImages && (
          <>
            <input
              ref={imageInputRef}
              id="nexus-image-upload"
              name="images"
              type="file"
              multiple
              accept={ALLOWED_IMAGE_ACCEPT}
              onChange={handleImageChange}
              className="hidden"
              aria-label="Attach images"
            />
            <button
              type="button"
              onClick={() => imageInputRef.current?.click()}
              disabled={disabled || isUploading}
              aria-label="Attach image"
              title="Attach JPEG, PNG, or WEBP image (max 4, 5 MB each)"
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
                <rect x="3" y="3" width="18" height="18" rx="2" ry="2" />
                <circle cx="9" cy="9" r="2" />
                <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" />
              </svg>
            </button>
          </>
        )}

        <textarea
          id="nexus-message-input"
          name="message"
          rows={1}
          value={text}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          placeholder="Ask me anything..."
          aria-label="Message input"
          className="flex-1 resize-none bg-transparent text-sm text-[#f2f6ff] placeholder:text-[#8d9bb5]/75 focus:outline-none leading-5 max-h-28 py-1"
        />

        {onStartVoice && (
          <button
            type="button"
            onClick={voiceStatus === 'recording' ? onStopVoice : onStartVoice}
            disabled={disabled || isGenerating || voiceStatus === 'transcribing'}
            aria-label={
              voiceStatus === 'recording' ? 'Stop voice recording' : 'Start voice input'
            }
            title={
              voiceStatus === 'recording'
                ? 'Stop and transcribe recording'
                : 'Voice input (max 2 min)'
            }
            className={`shrink-0 h-8 w-8 rounded-lg flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer ${
              voiceStatus === 'recording'
                ? 'bg-rose-500/20 border border-rose-400/55 text-rose-300 animate-pulse'
                : 'text-[#8d9bb5] hover:text-[#12d9f5] hover:bg-slate-800/55'
            }`}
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
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" y1="19" x2="12" y2="22" />
            </svg>
          </button>
        )}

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
            disabled={!canSend}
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
