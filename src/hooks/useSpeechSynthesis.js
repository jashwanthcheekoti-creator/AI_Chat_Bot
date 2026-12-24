import { useCallback, useEffect, useRef, useState } from 'react'

const MAX_CHUNK_CHARS = 260

export function isSpeechSynthesisSupported() {
  return (
    typeof window !== 'undefined' &&
    typeof window.speechSynthesis !== 'undefined' &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  )
}

/**
 * Convert Markdown assistant responses into clean, readable plain text for TTS
 * without altering the stored message content.
 */
export function stripMarkdownForSpeech(raw) {
  if (!raw || typeof raw !== 'string') return ''
  let text = raw

  // Replace fenced code blocks with a brief spoken note
  text = text.replace(/```[\s\S]*?```/g, ' Code block omitted. ')
  // Remove inline HTML tags
  text = text.replace(/<[^>]+>/g, ' ')
  // Images: keep alt text if present
  text = text.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt) => (alt ? ` ${alt} ` : ' '))
  // Links: keep readable label, drop URL
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
  // Inline code: drop backticks
  text = text.replace(/`([^`]+)`/g, '$1')
  // Headings, blockquotes, horizontal rules
  text = text.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  text = text.replace(/^\s{0,3}>\s?/gm, '')
  text = text.replace(/^\s*([-*_]){3,}\s*$/gm, ' ')
  // Table separator rows (| --- | --- |)
  text = text.replace(/^\s*\|?[\s:-]+\|[\s|:-]+\s*$/gm, ' ')
  // Table row pipes -> readable pauses
  text = text.replace(/\|/g, ', ')
  // List bullets / numbering
  text = text.replace(/^\s*[-*+]\s+/gm, '')
  text = text.replace(/^\s*\d+[.)]\s+/gm, '')
  // Bold / italic / strikethrough markers
  text = text.replace(/(\*\*|__)(.*?)\1/g, '$2')
  text = text.replace(/(\*|_)(.*?)\1/g, '$2')
  text = text.replace(/~~(.*?)~~/g, '$1')
  // Collapse whitespace
  text = text.replace(/[ \t]+/g, ' ')
  text = text.replace(/\n{2,}/g, '. ')
  text = text.replace(/\n/g, ' ')
  text = text.replace(/\s+([.,!?;:])/g, '$1')
  text = text.replace(/,\s*,+/g, ',')
  return text.trim()
}

/**
 * Split cleaned text into sequential sentence-based chunks (~200-300 chars)
 * without splitting words or dropping content.
 */
export function chunkTextForSpeech(text, maxChars = MAX_CHUNK_CHARS) {
  const cleaned = (text || '').trim()
  if (!cleaned) return []

  const sentences = cleaned.match(/[^.!?]+[.!?]*\s*/g) || [cleaned]
  const chunks = []
  let current = ''

  const pushWordSplit = (longSentence) => {
    const words = longSentence.trim().split(/\s+/)
    let piece = ''
    for (const word of words) {
      if (!piece) {
        piece = word
      } else if (piece.length + 1 + word.length <= maxChars) {
        piece = `${piece} ${word}`
      } else {
        chunks.push(piece)
        piece = word
      }
    }
    if (piece) chunks.push(piece)
  }

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim()
    if (!sentence) continue

    if (sentence.length > maxChars) {
      if (current) {
        chunks.push(current)
        current = ''
      }
      pushWordSplit(sentence)
      continue
    }

    if (!current) {
      current = sentence
    } else if (current.length + 1 + sentence.length <= maxChars) {
      current = `${current} ${sentence}`
    } else {
      chunks.push(current)
      current = sentence
    }
  }

  if (current) chunks.push(current)
  return chunks
}

function pickDefaultVoice(voices) {
  if (!Array.isArray(voices) || voices.length === 0) return null
  const enVoices = voices.filter((v) =>
    typeof v.lang === 'string' && v.lang.toLowerCase().startsWith('en'),
  )
  const pool = enVoices.length > 0 ? enVoices : voices
  return (
    pool.find((v) => v.default) ||
    pool.find((v) => v.localService) ||
    pool[0] ||
    null
  )
}

/**
 * Browser-native SpeechSynthesis hook with sentence chunking, Markdown cleanup,
 * single-active-message locking, and full lifecycle cleanup.
 */
export function useSpeechSynthesis() {
  const [status, setStatus] = useState('idle') // 'idle' | 'speaking' | 'paused'
  const [speakingMessageId, setSpeakingMessageId] = useState(null)
  const [supported] = useState(() => isSpeechSynthesisSupported())

  const voicesRef = useRef([])
  const queueRef = useRef([])
  const queueIndexRef = useRef(0)
  const queueIdRef = useRef(0)
  const activeUtteranceRef = useRef(null)

  useEffect(() => {
    if (!supported) return undefined
    const synth = window.speechSynthesis

    const loadVoices = () => {
      try {
        voicesRef.current = synth.getVoices() || []
      } catch {
        voicesRef.current = []
      }
    }

    loadVoices()
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', loadVoices)
      return () => synth.removeEventListener('voiceschanged', loadVoices)
    }
    return undefined
  }, [supported])

  const stop = useCallback(() => {
    queueIdRef.current += 1
    queueRef.current = []
    queueIndexRef.current = 0
    activeUtteranceRef.current = null
    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel()
      } catch {
        // Ignore browser cancel errors
      }
    }
    setStatus('idle')
    setSpeakingMessageId(null)
  }, [])

  useEffect(() => {
    return () => {
      queueIdRef.current += 1
      queueRef.current = []
      queueIndexRef.current = 0
      activeUtteranceRef.current = null
      if (isSpeechSynthesisSupported()) {
        try {
          window.speechSynthesis.cancel()
        } catch {
          // Ignore unmount cancel errors
        }
      }
    }
  }, [])

  const speak = useCallback((rawText, messageId) => {
    if (!isSpeechSynthesisSupported()) return
    const cleaned = stripMarkdownForSpeech(rawText)
    const chunks = chunkTextForSpeech(cleaned)
    if (chunks.length === 0) return

    // Stop any existing speech queue before starting the new message
    queueIdRef.current += 1
    const myQueueId = queueIdRef.current
    try {
      window.speechSynthesis.cancel()
    } catch {
      // Ignore cancel race
    }

    queueRef.current = chunks
    queueIndexRef.current = 0
    setSpeakingMessageId(messageId)
    setStatus('speaking')

    function speakNextChunk() {
      if (queueIdRef.current !== myQueueId) return
      const activeChunks = queueRef.current
      const idx = queueIndexRef.current

      if (idx >= activeChunks.length) {
        activeUtteranceRef.current = null
        queueRef.current = []
        queueIndexRef.current = 0
        setStatus('idle')
        setSpeakingMessageId(null)
        return
      }

      const utterance = new window.SpeechSynthesisUtterance(activeChunks[idx])
      const voice = pickDefaultVoice(voicesRef.current)
      if (voice) utterance.voice = voice
      utterance.rate = 1.0
      utterance.pitch = 1.0

      utterance.onstart = () => {
        if (queueIdRef.current !== myQueueId) return
        setStatus('speaking')
      }

      utterance.onpause = () => {
        if (queueIdRef.current !== myQueueId) return
        setStatus('paused')
      }

      utterance.onresume = () => {
        if (queueIdRef.current !== myQueueId) return
        setStatus('speaking')
      }

      utterance.onend = () => {
        if (queueIdRef.current !== myQueueId) return
        queueIndexRef.current += 1
        speakNextChunk()
      }

      utterance.onerror = () => {
        if (queueIdRef.current !== myQueueId) return
        activeUtteranceRef.current = null
        queueRef.current = []
        queueIndexRef.current = 0
        setStatus('idle')
        setSpeakingMessageId(null)
      }

      activeUtteranceRef.current = utterance
      try {
        window.speechSynthesis.speak(utterance)
      } catch {
        if (queueIdRef.current !== myQueueId) return
        activeUtteranceRef.current = null
        setStatus('idle')
        setSpeakingMessageId(null)
      }
    }

    speakNextChunk()
  }, [])

  const pause = useCallback(() => {
    if (!isSpeechSynthesisSupported()) return
    try {
      if (window.speechSynthesis.speaking && !window.speechSynthesis.paused) {
        window.speechSynthesis.pause()
        setStatus('paused')
      }
    } catch {
      // Ignore pause errors
    }
  }, [])

  const resume = useCallback(() => {
    if (!isSpeechSynthesisSupported()) return
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume()
        setStatus('speaking')
      }
    } catch {
      // Ignore resume errors
    }
  }, [])

  return {
    supported,
    status,
    speakingMessageId,
    isSpeaking: status === 'speaking',
    isPaused: status === 'paused',
    speak,
    pause,
    resume,
    stop,
  }
}
