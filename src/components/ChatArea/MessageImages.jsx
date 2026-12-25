import { useCallback, useEffect, useRef, useState } from 'react'
import { getMediaSignedUrl } from '../../lib/media'

function MessageImageTile({ item, onOpenPreview }) {
  const [src, setSrc] = useState(item.previewUrl || null)
  const [failed, setFailed] = useState(false)
  const [retried, setRetried] = useState(false)
  const [loading, setLoading] = useState(!item.previewUrl)
  const mountedRef = useRef(true)
  const requestIdRef = useRef(0)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const fetchSignedUrl = useCallback(async () => {
    const reqId = ++requestIdRef.current
    setLoading(true)
    try {
      const data = await getMediaSignedUrl(item.id)
      if (!mountedRef.current || requestIdRef.current !== reqId) return
      setSrc(data.signed_url)
      setFailed(false)
    } catch {
      if (!mountedRef.current || requestIdRef.current !== reqId) return
      setFailed(true)
    } finally {
      if (mountedRef.current && requestIdRef.current === reqId) {
        setLoading(false)
      }
    }
  }, [item.id])

  useEffect(() => {
    if (item.previewUrl) return undefined
    let active = true
    const reqId = ++requestIdRef.current
    getMediaSignedUrl(item.id)
      .then((data) => {
        if (!active || !mountedRef.current || requestIdRef.current !== reqId) return
        setSrc(data.signed_url)
        setFailed(false)
      })
      .catch(() => {
        if (!active || !mountedRef.current || requestIdRef.current !== reqId) return
        setFailed(true)
      })
      .finally(() => {
        if (active && mountedRef.current && requestIdRef.current === reqId) {
          setLoading(false)
        }
      })
    return () => {
      active = false
    }
  }, [item.id, item.previewUrl])

  const handleImgError = () => {
    // Attempt one silent signed-URL refresh if expired; otherwise show unavailable + retry
    if (!retried) {
      setRetried(true)
      fetchSignedUrl()
    } else {
      setFailed(true)
      setLoading(false)
    }
  }

  const handleManualRetry = () => {
    setRetried(false)
    setFailed(false)
    setSrc(null)
    fetchSignedUrl()
  }

  if (failed) {
    return (
      <div
        className="h-24 w-28 rounded-lg border border-slate-700/70 bg-[#050d20] flex flex-col items-center justify-center gap-1.5 px-2 text-center"
        title={item.filename || 'Image unavailable'}
      >
        <span className="text-[10px] text-[#8d9bb5]">Image unavailable</span>
        <button
          type="button"
          onClick={handleManualRetry}
          className="rounded border border-[#12d9f5]/40 px-2 py-0.5 text-[10px] text-[#d8f7ff] hover:border-[#12d9f5] hover:bg-[#12d9f5]/10 transition-colors cursor-pointer"
        >
          Retry
        </button>
      </div>
    )
  }

  if (loading || !src) {
    return (
      <div className="h-24 w-28 rounded-lg border border-slate-800/70 bg-[#050d20] animate-pulse" />
    )
  }

  return (
    <button
      type="button"
      onClick={() => onOpenPreview?.({ src, filename: item.filename || 'Image' })}
      className="group relative h-24 w-28 overflow-hidden rounded-lg border border-[#12d9f5]/25 bg-[#050d20] hover:border-[#12d9f5]/60 transition-colors cursor-pointer"
      title={item.filename || 'View image'}
    >
      <img
        src={src}
        alt={item.filename || 'Attached image'}
        onError={handleImgError}
        className="h-full w-full object-cover"
      />
    </button>
  )
}

export function MessageImages({ media = [] }) {
  const [preview, setPreview] = useState(null)

  useEffect(() => {
    if (!preview) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setPreview(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [preview])

  if (!Array.isArray(media) || media.length === 0) return null

  return (
    <>
      <div className="mb-2 flex flex-wrap gap-2">
        {media.map((item) => (
          <MessageImageTile
            key={`${item.id}:${item.previewUrl || ''}`}
            item={item}
            onOpenPreview={setPreview}
          />
        ))}
      </div>

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={preview.filename}
          onClick={() => setPreview(null)}
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/80 backdrop-blur-xs p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-4xl max-h-[90vh] flex flex-col items-center gap-2"
          >
            <img
              src={preview.src}
              alt={preview.filename}
              className="max-h-[82vh] max-w-full rounded-xl border border-slate-700/70 object-contain"
            />
            <div className="flex items-center gap-3 text-xs text-[#d8f7ff]">
              <span className="truncate max-w-[320px]">{preview.filename}</span>
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="rounded-md border border-slate-700 bg-[#050d20] px-2.5 py-1 text-[11px] hover:border-[#12d9f5]/50 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

export default MessageImages
