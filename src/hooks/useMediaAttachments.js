import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MAX_IMAGES_PER_MESSAGE,
  uploadMediaImage,
  validateClientImage,
} from '../lib/media'

const NEW_CHAT_KEY = '__new__'

function toKey(chatId) {
  return chatId !== null && chatId !== undefined ? String(chatId) : NEW_CHAT_KEY
}

/**
 * Manages per-conversation pending image attachments, client-side object URL
 * previews, upload progress/errors, and cleanup across chat switches/sign-out.
 */
export function useMediaAttachments(activeChatId) {
  const [imagesByChat, setImagesByChat] = useState({})
  const [uploadingByChat, setUploadingByChat] = useState({})
  const [errorByChat, setErrorByChat] = useState({})
  const previewUrlsRef = useRef(new Set())
  const inFlightKeysRef = useRef(new Set())

  useEffect(() => {
    const urls = previewUrlsRef.current
    return () => {
      for (const url of urls) {
        URL.revokeObjectURL(url)
      }
      urls.clear()
    }
  }, [])

  const currentKey = toKey(activeChatId)
  const currentImages = imagesByChat[currentKey] ?? []
  const currentUploading = uploadingByChat[currentKey] ?? []
  const currentError = errorByChat[currentKey] ?? ''

  const setErrorForKey = useCallback((key, msg) => {
    setErrorByChat((prev) => {
      const next = { ...prev }
      if (msg) next[key] = msg
      else delete next[key]
      return next
    })
  }, [])

  const uploadImages = useCallback(
    async (files, { conversationId = activeChatId } = {}) => {
      if (!Array.isArray(files) || files.length === 0) return
      const targetKey = toKey(conversationId)
      setErrorForKey(targetKey, '')

      const existingCount = (imagesByChat[targetKey] ?? []).length
      const inFlightCount = (uploadingByChat[targetKey] ?? []).length
      const remainingSlots = MAX_IMAGES_PER_MESSAGE - existingCount - inFlightCount

      if (remainingSlots <= 0) {
        setErrorForKey(
          targetKey,
          `Maximum of ${MAX_IMAGES_PER_MESSAGE} images per message reached.`,
        )
        return
      }

      const filesToProcess = files.slice(0, remainingSlots)
      const errors = []
      if (files.length > remainingSlots) {
        errors.push(
          `Only ${remainingSlots} more image${remainingSlots === 1 ? '' : 's'} allowed (max ${MAX_IMAGES_PER_MESSAGE} per message).`,
        )
      }

      const numericConvId = Number(conversationId)
      const validConvId =
        conversationId !== null &&
        Number.isInteger(numericConvId) &&
        numericConvId > 0
          ? numericConvId
          : null

      for (const file of filesToProcess) {
        const validationErr = validateClientImage(file)
        if (validationErr) {
          errors.push(`${file.name}: ${validationErr}`)
          continue
        }

        const dedupeKey = `${targetKey}:${file.name}:${file.size}:${file.lastModified}`
        if (inFlightKeysRef.current.has(dedupeKey)) {
          continue
        }
        inFlightKeysRef.current.add(dedupeKey)

        const previewUrl = URL.createObjectURL(file)
        previewUrlsRef.current.add(previewUrl)
        const tempId = `${file.name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

        setUploadingByChat((prev) => ({
          ...prev,
          [targetKey]: [...(prev[targetKey] ?? []), { tempId, name: file.name, previewUrl }],
        }))

        try {
          const uploaded = await uploadMediaImage(file, {
            conversationId: validConvId,
          })
          setImagesByChat((prev) => {
            const existing = prev[targetKey] ?? []
            if (existing.some((item) => item.id === uploaded.id)) return prev
            return {
              ...prev,
              [targetKey]: [
                ...existing,
                {
                  id: uploaded.id,
                  filename: uploaded.filename,
                  mime_type: uploaded.mime_type,
                  size_bytes: uploaded.size_bytes,
                  width: uploaded.width,
                  height: uploaded.height,
                  status: uploaded.status,
                  previewUrl,
                },
              ],
            }
          })
        } catch (err) {
          URL.revokeObjectURL(previewUrl)
          previewUrlsRef.current.delete(previewUrl)
          errors.push(
            `${file.name}: ${err instanceof Error && err.message ? err.message : 'Upload failed.'}`,
          )
        } finally {
          inFlightKeysRef.current.delete(dedupeKey)
          setUploadingByChat((prev) => {
            const filtered = (prev[targetKey] ?? []).filter((item) => item.tempId !== tempId)
            const next = { ...prev }
            if (filtered.length === 0) delete next[targetKey]
            else next[targetKey] = filtered
            return next
          })
        }
      }

      if (errors.length > 0) {
        setErrorForKey(targetKey, errors.join(' | '))
      }
    },
    [activeChatId, imagesByChat, uploadingByChat, setErrorForKey],
  )

  const removeImage = useCallback(
    (mediaId, chatId = activeChatId) => {
      const key = toKey(chatId)
      setImagesByChat((prev) => {
        const list = prev[key] ?? []
        const removed = list.find((item) => item.id === mediaId)
        if (removed?.previewUrl) {
          URL.revokeObjectURL(removed.previewUrl)
          previewUrlsRef.current.delete(removed.previewUrl)
        }
        const filtered = list.filter((item) => item.id !== mediaId)
        const next = { ...prev }
        if (filtered.length === 0) delete next[key]
        else next[key] = filtered
        return next
      })
    },
    [activeChatId],
  )

  const clearPendingForChat = useCallback(
    (chatId = activeChatId, { revokePreviews = false } = {}) => {
      const key = toKey(chatId)
      setImagesByChat((prev) => {
        const list = prev[key] ?? []
        if (revokePreviews) {
          for (const item of list) {
            if (item.previewUrl) {
              URL.revokeObjectURL(item.previewUrl)
              previewUrlsRef.current.delete(item.previewUrl)
            }
          }
        }
        if (!prev[key]) return prev
        const next = { ...prev }
        delete next[key]
        return next
      })
      setErrorForKey(key, '')
    },
    [activeChatId, setErrorForKey],
  )

  const dismissError = useCallback(
    (chatId = activeChatId) => setErrorForKey(toKey(chatId), ''),
    [activeChatId, setErrorForKey],
  )

  const revokePreviewUrl = useCallback((url) => {
    if (!url || typeof url !== 'string') return
    URL.revokeObjectURL(url)
    previewUrlsRef.current.delete(url)
  }, [])

  const clearAll = useCallback(() => {
    for (const url of previewUrlsRef.current) {
      URL.revokeObjectURL(url)
    }
    previewUrlsRef.current.clear()
    inFlightKeysRef.current.clear()
    setImagesByChat({})
    setUploadingByChat({})
    setErrorByChat({})
  }, [])

  const getPendingForChat = useCallback(
    (chatId = activeChatId) => imagesByChat[toKey(chatId)] ?? [],
    [activeChatId, imagesByChat],
  )

  return {
    currentImages,
    currentUploading,
    currentError,
    isUploading: currentUploading.length > 0,
    uploadImages,
    removeImage,
    clearPendingForChat,
    dismissError,
    clearAll,
    revokePreviewUrl,
    getPendingForChat,
  }
}
