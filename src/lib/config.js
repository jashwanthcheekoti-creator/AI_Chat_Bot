const DEFAULT_API_BASE_URL = 'http://localhost:8000'

function normalizeBaseUrl(rawUrl) {
  const value = typeof rawUrl === 'string' ? rawUrl.trim() : ''
  const base = value || DEFAULT_API_BASE_URL
  return base.replace(/\/+$/, '')
}

export const API_BASE_URL = normalizeBaseUrl(import.meta.env.VITE_API_BASE_URL)

export const API_ENDPOINTS = {
  chatStream: `${API_BASE_URL}/chat/stream`,
  memories: `${API_BASE_URL}/memories`,
  documents: `${API_BASE_URL}/documents`,
  media: `${API_BASE_URL}/media`,
  audioTranscribe: `${API_BASE_URL}/audio/transcribe`,
}
