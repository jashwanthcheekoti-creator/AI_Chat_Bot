import { useCallback, useEffect, useRef, useState } from 'react'
import {
  MAX_RECORDING_SECONDS,
  isVoiceRecordingSupported,
  selectSupportedAudioMimeType,
  transcribeAudio,
} from '../lib/audio'

/**
 * Manages browser MediaRecorder voice input -> ephemeral POST /audio/transcribe.
 * States: 'idle' | 'recording' | 'transcribing' | 'error'.
 *
 * Guarantees:
 * - Never touches browser APIs at module load time.
 * - Stops all MediaStream tracks on stop, cancel, error, chat switch, and unmount.
 * - Discards stale async transcription results across conversation switches.
 * - Never persists audio to localStorage, IndexedDB, Storage, or Postgres.
 */
export function useVoiceRecorder({ onTranscript, maxSeconds = MAX_RECORDING_SECONDS } = {}) {
  const [status, setStatus] = useState('idle') // 'idle' | 'recording' | 'transcribing' | 'error'
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [error, setError] = useState('')

  const mediaRecorderRef = useRef(null)
  const streamRef = useRef(null)
  const chunksRef = useRef([])
  const timerRef = useRef(null)
  const abortRef = useRef(null)
  const generationRef = useRef(0)
  const cancelledRef = useRef(false)
  const onTranscriptRef = useRef(onTranscript)

  useEffect(() => {
    onTranscriptRef.current = onTranscript
  }, [onTranscript])

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  const stopTracks = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop()
        } catch {
          // Ignore track stop errors
        }
      }
      streamRef.current = null
    }
  }, [])

  const releaseRecorder = useCallback(() => {
    if (mediaRecorderRef.current) {
      mediaRecorderRef.current.ondataavailable = null
      mediaRecorderRef.current.onstop = null
      mediaRecorderRef.current.onerror = null
      mediaRecorderRef.current = null
    }
    chunksRef.current = []
  }, [])

  const abortUpload = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort()
      abortRef.current = null
    }
  }, [])

  const cancelRecording = useCallback(() => {
    generationRef.current += 1
    cancelledRef.current = true
    clearTimer()
    abortUpload()
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop()
      } catch {
        // Ignore stop race
      }
    }
    releaseRecorder()
    stopTracks()
    setElapsedSeconds(0)
    setError('')
    setStatus('idle')
  }, [abortUpload, clearTimer, releaseRecorder, stopTracks])

  useEffect(() => {
    return () => {
      generationRef.current += 1
      cancelledRef.current = true
      clearTimer()
      abortUpload()
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop()
        } catch {
          // Ignore unmount race
        }
      }
      releaseRecorder()
      stopTracks()
    }
  }, [abortUpload, clearTimer, releaseRecorder, stopTracks])

  const stopAndTranscribe = useCallback(() => {
    if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') {
      return
    }
    cancelledRef.current = false
    clearTimer()
    try {
      mediaRecorderRef.current.stop()
    } catch {
      releaseRecorder()
      stopTracks()
      setError('Unable to finalize recording.')
      setStatus('error')
    }
  }, [clearTimer, releaseRecorder, stopTracks])

  const startRecording = useCallback(async () => {
    if (status === 'recording' || status === 'transcribing') return
    if (!isVoiceRecordingSupported()) {
      setError('Voice recording is not supported in this browser.')
      setStatus('error')
      return
    }

    const myGen = ++generationRef.current
    cancelledRef.current = false
    setError('')
    setElapsedSeconds(0)

    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch (err) {
      if (generationRef.current !== myGen) return
      const name = err?.name || ''
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setError('Microphone permission was denied.')
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setError('No microphone device was found.')
      } else {
        setError('Unable to access the microphone.')
      }
      setStatus('error')
      return
    }

    if (generationRef.current !== myGen || cancelledRef.current) {
      for (const track of stream.getTracks()) track.stop()
      return
    }

    const mimeType = selectSupportedAudioMimeType()
    let recorder = null
    try {
      recorder = mimeType
        ? new window.MediaRecorder(stream, { mimeType })
        : new window.MediaRecorder(stream)
    } catch {
      for (const track of stream.getTracks()) track.stop()
      setError('Unable to initialize audio recorder.')
      setStatus('error')
      return
    }

    streamRef.current = stream
    mediaRecorderRef.current = recorder
    chunksRef.current = []

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunksRef.current.push(event.data)
      }
    }

    recorder.onerror = () => {
      if (generationRef.current !== myGen) return
      clearTimer()
      releaseRecorder()
      stopTracks()
      setElapsedSeconds(0)
      setError('Recording encountered an error.')
      setStatus('error')
    }

    recorder.onstop = async () => {
      const wasCancelled = cancelledRef.current || generationRef.current !== myGen
      const recordedChunks = chunksRef.current
      const chosenMime = recorder.mimeType || mimeType || 'audio/webm'

      clearTimer()
      releaseRecorder()
      stopTracks()
      setElapsedSeconds(0)

      if (wasCancelled) return

      const blob = new Blob(recordedChunks, { type: chosenMime })
      if (blob.size === 0) {
        setError('No audio was captured. Please try again.')
        setStatus('error')
        return
      }

      const controller = new AbortController()
      abortRef.current = controller
      setStatus('transcribing')

      try {
        const result = await transcribeAudio(blob, { signal: controller.signal })
        if (generationRef.current !== myGen || controller.signal.aborted) return

        const text = (result?.transcript || '').trim()
        if (!text) {
          setError('No speech was detected in the recording.')
          setStatus('error')
          return
        }

        setError('')
        setStatus('idle')
        onTranscriptRef.current?.(text)
      } catch (err) {
        if (err?.name === 'AbortError' || generationRef.current !== myGen) return
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Audio transcription failed.',
        )
        setStatus('error')
      } finally {
        if (abortRef.current === controller) {
          abortRef.current = null
        }
      }
    }

    try {
      recorder.start(250)
    } catch {
      releaseRecorder()
      stopTracks()
      setError('Unable to start audio recording.')
      setStatus('error')
      return
    }

    setStatus('recording')
    const startedAt = Date.now()
    timerRef.current = window.setInterval(() => {
      if (generationRef.current !== myGen) {
        clearTimer()
        return
      }
      const elapsed = Math.floor((Date.now() - startedAt) / 1000)
      setElapsedSeconds(Math.min(elapsed, maxSeconds))
      if (elapsed >= maxSeconds) {
        stopAndTranscribe()
      }
    }, 250)
  }, [clearTimer, maxSeconds, releaseRecorder, status, stopAndTranscribe, stopTracks])

  const dismissError = useCallback(() => {
    setError('')
    setStatus((prev) => (prev === 'error' ? 'idle' : prev))
  }, [])

  return {
    status,
    elapsedSeconds,
    maxSeconds,
    error,
    isRecording: status === 'recording',
    isTranscribing: status === 'transcribing',
    startRecording,
    stopAndTranscribe,
    cancelRecording,
    dismissError,
  }
}
