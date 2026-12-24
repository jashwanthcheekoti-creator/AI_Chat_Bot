import { useEffect, useState } from 'react'
import { API_ENDPOINTS } from '../../lib/config'
import { supabase } from '../../lib/supabase'

const MEMORY_API_URL = API_ENDPOINTS.memories
const CATEGORIES = ['general', 'preference', 'fact', 'project', 'goal']

async function getAuthHeaders() {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) {
    throw new Error('Your session has expired. Please sign in again.')
  }
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  }
}

/**
 * Memory & Context Management Modal styled to match NEXUS AI.
 * Allows viewing, creating, editing, deleting, and toggling persistent memories
 * and cross-chat retrieval. All mutations go through the authenticated FastAPI
 * backend under Supabase RLS.
 */
export function MemoryModal({
  isOpen,
  onClose,
  useMemory,
  onToggleMemory,
  useRetrieval,
  onToggleRetrieval,
}) {
  const [memories, setMemories] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [newContent, setNewContent] = useState('')
  const [newCategory, setNewCategory] = useState('preference')
  const [submitting, setSubmitting] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [editContent, setEditContent] = useState('')
  const [editCategory, setEditCategory] = useState('general')

  useEffect(() => {
    if (!isOpen) return undefined
    let cancelled = false

    getAuthHeaders()
      .then((headers) => fetch(MEMORY_API_URL, { headers }))
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}))
          throw new Error(body.detail || `Failed to load memories (${res.status}).`)
        }
        return res.json()
      })
      .then((data) => {
        if (cancelled) return
        setMemories(Array.isArray(data?.memories) ? data.memories : [])
        setError('')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Unable to load memories.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      cancelled = true
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [isOpen, onClose])

  if (!isOpen) return null

  const handleAddMemory = async (event) => {
    event.preventDefault()
    const content = newContent.trim()
    if (!content || submitting) return

    setSubmitting(true)
    setError('')
    setNotice('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch(MEMORY_API_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({ content, category: newCategory }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.detail || 'Unable to save memory.')
      }
      if (body.duplicate) {
        setNotice('That memory already exists.')
      } else if (body.memory) {
        setMemories((prev) => [body.memory, ...prev])
        setNewContent('')
        setNotice('Memory saved.')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save memory.')
    } finally {
      setSubmitting(false)
    }
  }

  const startEdit = (mem) => {
    setEditingId(mem.id)
    setEditContent(mem.content)
    setEditCategory(mem.category || 'general')
    setError('')
    setNotice('')
  }

  const handleSaveEdit = async (memoryId) => {
    const content = editContent.trim()
    if (!content || submitting) return
    setSubmitting(true)
    setError('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch(`${MEMORY_API_URL}/${memoryId}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ content, category: editCategory }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        throw new Error(body.detail || 'Unable to update memory.')
      }
      if (body.memory) {
        setMemories((prev) =>
          prev.map((m) => (m.id === memoryId ? body.memory : m)),
        )
      }
      setEditingId(null)
      setNotice('Memory updated.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update memory.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleDelete = async (memoryId) => {
    setError('')
    setNotice('')
    try {
      const headers = await getAuthHeaders()
      const res = await fetch(`${MEMORY_API_URL}/${memoryId}`, {
        method: 'DELETE',
        headers,
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.detail || 'Unable to delete memory.')
      }
      setMemories((prev) => prev.filter((m) => m.id !== memoryId))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete memory.')
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 backdrop-blur-xs px-4"
      role="dialog"
      aria-modal="true"
      aria-label="Memory and Context Settings"
    >
      <div className="w-full max-w-[540px] max-h-[85vh] flex flex-col rounded-2xl border border-slate-800/90 bg-[#050d20] text-[#f2f6ff] shadow-[0_24px_80px_rgba(0,0,0,0.75)]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800/70">
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-[#f2f6ff]">
              Memory & Context
            </h2>
            <p className="text-[11px] text-[#8d9bb5] mt-0.5">
              Manage what NEXUS AI remembers across conversations.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close memory settings"
            className="h-8 w-8 rounded-lg border border-slate-800 text-[#8d9bb5] hover:text-[#f2f6ff] hover:bg-slate-800/60 flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Toggles */}
        <div className="px-5 py-3 border-b border-slate-800/60 flex flex-col gap-2.5">
          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-xs font-medium text-[#f2f6ff]">
                Use saved memories
              </p>
              <p className="text-[11px] text-[#8d9bb5]">
                Inject relevant long-term memories into responses.
              </p>
            </div>
            <input
              type="checkbox"
              checked={useMemory}
              onChange={(e) => onToggleMemory?.(e.target.checked)}
              className="h-4 w-4 accent-[#12d9f5] cursor-pointer"
            />
          </label>

          <label className="flex items-center justify-between gap-3 cursor-pointer">
            <div>
              <p className="text-xs font-medium text-[#f2f6ff]">
                Cross-chat retrieval
              </p>
              <p className="text-[11px] text-[#8d9bb5]">
                Search past conversations for relevant context excerpts.
              </p>
            </div>
            <input
              type="checkbox"
              checked={useRetrieval}
              onChange={(e) => onToggleRetrieval?.(e.target.checked)}
              className="h-4 w-4 accent-[#12d9f5] cursor-pointer"
            />
          </label>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div
              role="alert"
              className="rounded-lg border border-rose-500/40 bg-rose-950/35 px-3 py-2 text-xs text-rose-200"
            >
              {error}
            </div>
          )}
          {notice && (
            <div
              role="status"
              className="rounded-lg border border-[#12d9f5]/35 bg-[#092136]/70 px-3 py-2 text-xs text-[#d8f7ff]"
            >
              {notice}
            </div>
          )}

          {/* Add new memory */}
          <form onSubmit={handleAddMemory} className="space-y-2">
            <label
              htmlFor="new-memory-input"
              className="block text-[11px] font-medium uppercase tracking-wider text-[#6b7a99]"
            >
              Add a memory
            </label>
            <textarea
              id="new-memory-input"
              rows={2}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="e.g., I prefer concise answers with Java examples."
              className="w-full resize-none rounded-xl border border-slate-700/60 bg-[#071225] px-3 py-2 text-xs text-[#f2f6ff] placeholder:text-[#6b7a99] focus:border-[#12d9f5]/60 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value)}
                aria-label="Memory category"
                className="rounded-lg border border-slate-700/60 bg-[#071225] px-2.5 py-1.5 text-xs text-[#f2f6ff] focus:border-[#12d9f5]/60 focus:outline-none"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat.charAt(0).toUpperCase() + cat.slice(1)}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={submitting || !newContent.trim()}
                className="rounded-lg border border-[#12d9f5]/45 bg-[#092136] px-3 py-1.5 text-xs font-medium text-[#d8f7ff] hover:border-[#12d9f5]/75 hover:bg-[#0d2c47] disabled:opacity-45 cursor-pointer"
              >
                {submitting ? 'Saving...' : 'Save memory'}
              </button>
            </div>
          </form>

          {/* Existing memories list */}
          <div className="space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[#6b7a99]">
              Saved memories ({memories.length})
            </p>
            {loading ? (
              <p className="text-xs text-[#8d9bb5] py-3">Loading memories...</p>
            ) : memories.length === 0 ? (
              <p className="text-xs text-[#6b7a99] py-3">
                No memories saved yet. Try saying &ldquo;Remember that...&rdquo; in chat or add one above.
              </p>
            ) : (
              <div className="space-y-2">
                {memories.map((mem) => (
                  <div
                    key={mem.id}
                    className="rounded-xl border border-slate-800/80 bg-[#071225] p-3 text-xs space-y-2"
                  >
                    {editingId === mem.id ? (
                      <>
                        <textarea
                          rows={2}
                          value={editContent}
                          onChange={(e) => setEditContent(e.target.value)}
                          className="w-full resize-none rounded-lg border border-[#12d9f5]/45 bg-[#050d20] px-2.5 py-1.5 text-xs text-[#f2f6ff] focus:outline-none"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <select
                            value={editCategory}
                            onChange={(e) => setEditCategory(e.target.value)}
                            className="rounded-md border border-slate-700/70 bg-[#050d20] px-2 py-1 text-[11px] text-[#f2f6ff]"
                          >
                            {CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {cat.charAt(0).toUpperCase() + cat.slice(1)}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-md border border-slate-700/70 px-2 py-1 text-[11px] text-[#8d9bb5] hover:text-[#f2f6ff] cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveEdit(mem.id)}
                              disabled={submitting || !editContent.trim()}
                              className="rounded-md border border-[#12d9f5]/45 bg-[#092136] px-2 py-1 text-[11px] text-[#d8f7ff] hover:bg-[#0d2c47] disabled:opacity-45 cursor-pointer"
                            >
                              Save
                            </button>
                          </div>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-[#f2f6ff] leading-relaxed flex-1">
                            {mem.content}
                          </p>
                          <span className="shrink-0 rounded-full border border-[#702bde]/45 bg-[#702bde]/15 px-2 py-0.5 text-[10px] capitalize text-indigo-200">
                            {mem.category || 'general'}
                          </span>
                        </div>
                        <div className="flex items-center justify-end gap-2 pt-0.5">
                          <button
                            type="button"
                            onClick={() => startEdit(mem)}
                            className="text-[11px] text-[#8d9bb5] hover:text-[#12d9f5] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(mem.id)}
                            className="text-[11px] text-[#8d9bb5] hover:text-rose-300 cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

export default MemoryModal
