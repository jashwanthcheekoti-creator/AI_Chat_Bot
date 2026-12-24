import { API_ENDPOINTS } from './config'
import { supabase } from './supabase'

const MEDIA_API_URL = API_ENDPOINTS.media

export const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp']
export const ALLOWED_IMAGE_MIMES = ['image/jpeg', 'image/png', 'image/webp']
export const ALLOWED_IMAGE_ACCEPT = '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp'
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024 // 5 MB
export const MAX_IMAGES_PER_MESSAGE = 4

async function getAccessToken() {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) {
    throw new Error('Your session has expired. Please sign in again.')
  }
  return token
}

async function parseErrorDetail(response, fallbackMessage) {
  if (response.status === 401) {
    return 'Your session has expired. Please sign in again.'
  }
  try {
    const body = await response.json()
    if (typeof body?.detail === 'string' && body.detail.trim()) {
      return body.detail
    }
  } catch {
    // Ignore malformed error body
  }
  return fallbackMessage
}

export function isImageFile(file) {
  if (!file) return false
  const lowerName = (file.name || '').toLowerCase()
  const hasImageExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))
  const hasImageMime = ALLOWED_IMAGE_MIMES.includes((file.type || '').toLowerCase())
  return hasImageExt || hasImageMime
}

export function validateClientImage(file) {
  if (!file) return 'No image selected.'
  const lowerName = (file.name || '').toLowerCase()
  const hasExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lowerName.endsWith(ext))
  if (!hasExt) {
    return 'Unsupported image format. Allowed: JPEG, PNG, WEBP.'
  }
  if (file.type && !ALLOWED_IMAGE_MIMES.includes(file.type.toLowerCase())) {
    return 'Unsupported image MIME type. Allowed: JPEG, PNG, WEBP.'
  }
  if (file.size === 0) {
    return 'Uploaded image is empty.'
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'Image exceeds the maximum allowed size (5 MB).'
  }
  return null
}

/**
 * Upload an image through FastAPI (never directly to Supabase Storage).
 * Never sets Content-Type manually so the browser sets the multipart boundary.
 */
export async function uploadMediaImage(file, { conversationId = null } = {}) {
  const token = await getAccessToken()
  const formData = new FormData()
  formData.append('file', file)
  if (
    conversationId !== null &&
    conversationId !== undefined &&
    Number.isInteger(Number(conversationId)) &&
    Number(conversationId) > 0
  ) {
    formData.append('conversation_id', String(Number(conversationId)))
  }

  const response = await fetch(`${MEDIA_API_URL}/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  })

  if (!response.ok) {
    const detail = await parseErrorDetail(
      response,
      `Failed to upload image (${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = await response.json()
  if (!data?.media?.id) {
    throw new Error('Server did not return uploaded image metadata.')
  }
  return data.media
}

/**
 * Fetch a short-lived signed URL (300s TTL) for an owned media asset.
 */
export async function getMediaSignedUrl(mediaId) {
  const token = await getAccessToken()
  const response = await fetch(
    `${MEDIA_API_URL}/${encodeURIComponent(mediaId)}/url`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  )

  if (!response.ok) {
    const err = new Error(
      await parseErrorDetail(response, `Unable to load image (${response.status}).`),
    )
    err.status = response.status
    throw err
  }

  const data = await response.json()
  if (typeof data?.signed_url !== 'string' || !data.signed_url) {
    throw new Error('Server did not return a signed image URL.')
  }
  return data
}

/**
 * List metadata for media assets owned by the authenticated user.
 */
export async function listMedia({ conversationId = null } = {}) {
  const token = await getAccessToken()
  const params = new URLSearchParams()
  if (
    conversationId !== null &&
    conversationId !== undefined &&
    Number.isInteger(Number(conversationId)) &&
    Number(conversationId) > 0
  ) {
    params.set('conversation_id', String(Number(conversationId)))
  }
  const query = params.toString()
  const url = query ? `${MEDIA_API_URL}?${query}` : MEDIA_API_URL

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) {
    const detail = await parseErrorDetail(
      response,
      `Failed to load media (${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = await response.json()
  return Array.isArray(data?.media) ? data.media : []
}

/**
 * Delete a media asset by UUID (removes Storage object and DB metadata).
 */
export async function deleteMediaImage(mediaId) {
  const token = await getAccessToken()
  const response = await fetch(
    `${MEDIA_API_URL}/${encodeURIComponent(mediaId)}`,
    {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  )

  if (!response.ok) {
    const detail = await parseErrorDetail(
      response,
      `Failed to delete image (${response.status}).`,
    )
    throw new Error(detail)
  }

  return await response.json()
}
