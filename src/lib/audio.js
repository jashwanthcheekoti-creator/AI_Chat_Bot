import { API_ENDPOINTS } from './config'
import { supabase } from './supabase'

const TRANSCRIBE_API_URL = API_ENDPOINTS.audioTranscribe

export const MAX_RECORDING_SECONDS = 120

const PREFERRED_MIME_TYPES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
]

const MIME_TO_EXT = {
  'audio/webm': 'webm',
  'audio/mp4': 'm4a',
  'audio/ogg': 'ogg',
  'audio/wav': 'wav',
}

export function selectSupportedAudioMimeType() {
  if (typeof window === 'undefined' || typeof window.MediaRecorder === 'undefined') {
    return ''
  }
  const recorder = window.MediaRecorder
  if (typeof recorder.isTypeSupported !== 'function') {
    return ''
  }
  for (const candidate of PREFERRED_MIME_TYPES) {
    if (recorder.isTypeSupported(candidate)) {
      return candidate
    }
  }
  return ''
}

export function isVoiceRecordingSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
  )
}

export function formatRecordingTime(seconds) {
  const safe = Math.max(0, Math.floor(seconds))
  const mins = String(Math.floor(safe / 60)).padStart(2, '0')
  const secs = String(safe % 60).padStart(2, '0')
  return `${mins}:${secs}`
}

async function getAccessToken() {
  const { data } = await supabase.auth.getSession()
  const token = data?.session?.access_token
  if (!token) {
    throw new Error('Your session has expired. Please sign in again.')
  }
  return token
}

async function parseErrorDetail(response, fallback) {
  if (response.status === 401) {
    return 'Your session has expired. Please sign in again.'
  }
  try {
    const body = await response.json()
    if (typeof body?.detail === 'string' && body.detail.trim()) {
      return body.detail
    }
  } catch {
    // Ignore malformed JSON body
  }
  return fallback
}

/**
 * Upload an ephemeral recorded audio Blob to POST /audio/transcribe.
 * Never sets Content-Type manually so the browser provides the multipart boundary.
 * Never logs audio contents, transcripts, or access tokens.
 */
export async function transcribeAudio(blob, { signal } = {}) {
  if (!blob || blob.size === 0) {
    throw new Error('Recorded audio is empty.')
  }

  const baseMime = (blob.type || 'audio/webm').split(';', 1)[0].trim().toLowerCase()
  const ext = MIME_TO_EXT[baseMime] || 'webm'
  const file = new File([blob], `voice_input.${ext}`, {
    type: baseMime || 'audio/webm',
  })

  const token = await getAccessToken()
  const formData = new FormData()
  formData.append('file', file)

  const response = await fetch(TRANSCRIBE_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
    },
    body: formData,
    signal,
  })

  if (!response.ok) {
    const detail = await parseErrorDetail(
      response,
      `Audio transcription failed (${response.status}).`,
    )
    throw new Error(detail)
  }

  const data = await response.json()
  return {
    transcript: typeof data?.transcript === 'string' ? data.transcript : '',
    mime_type: data?.mime_type || baseMime,
    duration_seconds: data?.duration_seconds ?? null,
  }
}
