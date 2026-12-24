import { useCallback, useEffect, useState } from 'react'
import {
  deleteDocument,
  formatFileSize,
  listDocuments,
} from '../../lib/documents'

/**
 * Documents Manager Modal styled to match MemoryModal & NEXUS AI.
 * Displays uploaded document metadata, supports refresh and confirmed deletion.
 */
export function DocumentsModal({
  isOpen,
  onClose,
  onDocumentDeleted,
  refreshTrigger = 0,
}) {
  const [documents, setDocuments] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)

  const loadDocuments = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const items = await listDocuments()
      setDocuments(items)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to load documents.',
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) return undefined
    let active = true

    listDocuments()
      .then((items) => {
        if (!active) return
        setDocuments(items)
        setError('')
        setConfirmDeleteId(null)
      })
      .catch((err) => {
        if (!active) return
        setError(
          err instanceof Error ? err.message : 'Unable to load documents.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      active = false
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen, onClose, refreshTrigger])

  if (!isOpen) return null

  const handleConfirmDelete = async (docId) => {
    setDeletingId(docId)
    setError('')
    try {
      await deleteDocument(docId)
      setDocuments((prev) => prev.filter((d) => d.id !== docId))
      setConfirmDeleteId(null)
      onDocumentDeleted?.(docId)
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unable to delete document.',
      )
    } finally {
      setDeletingId(null)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-xs px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Uploaded Documents Manager"
    >
      <div className="w-full max-w-[560px] max-h-[85vh] flex flex-col rounded-2xl border border-slate-800/90 bg-[#050d20] text-[#f2f6ff] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-[#f2f6ff]">
              Documents
            </h2>
            <p className="text-[11px] text-[#8d9bb5] mt-0.5">
              Uploaded PDF, TXT, MD, CSV, and JSON files available for search.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={loadDocuments}
              disabled={loading}
              aria-label="Refresh documents"
              title="Refresh"
              className="h-8 px-2.5 rounded-lg border border-slate-800 text-[11px] text-[#8d9bb5] hover:text-[#12d9f5] hover:border-[#12d9f5]/40 hover:bg-slate-800/50 disabled:opacity-45 flex items-center gap-1 cursor-pointer"
            >
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close documents manager"
              className="h-8 w-8 rounded-lg border border-slate-800 text-[#8d9bb5] hover:text-[#f2f6ff] hover:bg-slate-800/60 flex items-center justify-center cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-3">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <p className="text-[11px] font-medium uppercase tracking-wider text-[#6b7a99]">
            Uploaded files ({documents.length})
          </p>

          {loading ? (
            <p className="text-xs text-[#8d9bb5] py-4">Loading documents...</p>
          ) : documents.length === 0 ? (
            <p className="text-xs text-[#6b7a99] py-4">
              No documents uploaded yet. Use the paperclip button in the chat composer to attach a file.
            </p>
          ) : (
            <div className="space-y-2">
              {documents.map((doc) => {
                const isConfirming = confirmDeleteId === doc.id
                const isDeleting = deletingId === doc.id
                const statusColor =
                  doc.status === 'ready'
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                    : doc.status === 'failed'
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                      : 'border-[#12d9f5]/40 bg-[#12d9f5]/15 text-[#7ff6ff]'

                return (
                  <div
                    key={doc.id}
                    className="rounded-xl border border-slate-800/80 bg-[#071225] p-3 text-xs space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p
                          className="font-medium text-[#f2f6ff] truncate"
                          title={doc.filename}
                        >
                          {doc.filename}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#8d9bb5]">
                          <span className="uppercase font-mono text-[10px] text-[#7ff6ff]">
                            {(doc.extension || '').replace('.', '') || 'file'}
                          </span>
                          <span>{formatFileSize(doc.size_bytes)}</span>
                          <span>
                            {doc.chunk_count ?? 0} chunk
                            {(doc.chunk_count ?? 0) === 1 ? '' : 's'}
                          </span>
                          {doc.page_count ? (
                            <span>
                              {doc.page_count} page
                              {doc.page_count === 1 ? '' : 's'}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] capitalize ${statusColor}`}
                      >
                        {doc.status || 'ready'}
                      </span>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-0.5">
                      {isConfirming ? (
                        <>
                          <span className="text-[11px] text-rose-200 mr-1">
                            Delete this file?
                          </span>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleConfirmDelete(doc.id)}
                            className="rounded-md border border-rose-400/45 bg-rose-500/20 px-2 py-0.5 text-[11px] text-rose-200 hover:bg-rose-500/30 disabled:opacity-45 cursor-pointer"
                          >
                            {isDeleting ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-md border border-slate-700/70 px-2 py-0.5 text-[11px] text-[#8d9bb5] hover:text-[#f2f6ff] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(doc.id)}
                          className="text-[11px] text-[#8d9bb5] hover:text-rose-300 cursor-pointer"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default DocumentsModal
