import { API_ENDPOINTS } from './config'
import { supabase } from './supabase'

const DOCUMENTS_API_URL = API_ENDPOINTS.documents

export const ALLOWED_DOCUMENT_EXTENSIONS = ['.pdf', '.txt', '.md', '.csv', '.json']
export const ALLOWED_DOCUMENT_ACCEPT = '.pdf,.txt,.md,.csv,.json'
export const MAX_PDF_BYTES = 10 * 1024 * 1024
export const MAX_TEXT_BYTES = 2 * 1024 * 1024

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

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function validateClientDocument(file) {
  if (!file) return 'No file selected.'
  const lowerName = (file.name || '').toLowerCase()
  const ext = ALLOWED_DOCUMENT_EXTENSIONS.find((item) => lowerName.endsWith(item))
  if (!ext) {
    return 'Unsupported file type. Allowed formats: PDF, TXT, MD, CSV, JSON.'
  }
  if (file.size === 0) {
    return 'Uploaded file is empty.'
  }
  const limit = ext === '.pdf' ? MAX_PDF_BYTES : MAX_TEXT_BYTES
  if (file.size > limit) {
    const limitMb = limit / (1024 * 1024)
    return `File exceeds the maximum allowed size (${limitMb} MB for ${ext.toUpperCase()}).`
  }
  return null
}

/**
 * Upload a single document using multipart FormData.
 * Never sets Content-Type manually so the browser supplies the boundary.
 */
export async function uploadDocument(file, { conversationId = null } = {}) {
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

  const response = await fetch(`${DOCUMENTS_API_URL}/upload`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
  })

  if (!response.ok) {
    const detail = await parseErrorDetail(
      response,
      `Failed to upload document (${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = await response.json()
  if (!data?.document?.id) {
    throw new Error('Server did not return uploaded document metadata.')
  }
  return data.document
}

/**
 * List metadata for documents owned by the authenticated user.
 */
export async function listDocuments({ conversationId = null } = {}) {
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
  const url = query ? `${DOCUMENTS_API_URL}?${query}` : DOCUMENTS_API_URL

  const response = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })

  if (!response.ok) {
    const detail = await parseErrorDetail(
      response,
      `Failed to load documents (${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = await response.json()
  return Array.isArray(data?.documents) ? data.documents : []
}

/**
 * Fetch metadata for a single document by UUID.
 */
export async function getDocumentMetadata(documentId) {
  const token = await getAccessToken()
  const response = await fetch(
    `${DOCUMENTS_API_URL}/${encodeURIComponent(documentId)}`,
    {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  )

  if (!response.ok) {
    const detail = await parseErrorDetail(
      response,
      `Failed to retrieve document metadata (${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = await response.json()
  return data?.document ?? null
}

/**
 * Delete a document by UUID (cascades chunks on the server).
 */
export async function deleteDocument(documentId) {
  const token = await getAccessToken()
  const response = await fetch(
    `${DOCUMENTS_API_URL}/${encodeURIComponent(documentId)}`,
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
      `Failed to delete document (${response.status}).`,
    )
    throw new Error(detail)
  }

  return await response.json()
}
