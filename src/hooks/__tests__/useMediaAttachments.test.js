import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, cleanup } from '@testing-library/react'

const mockUploadMediaImage = vi.fn()
const mockValidateClientImage = vi.fn()

vi.mock('../../lib/media', () => ({
  MAX_IMAGES_PER_MESSAGE: 4,
  uploadMediaImage: (...args) => mockUploadMediaImage(...args),
  validateClientImage: (...args) => mockValidateClientImage(...args),
}))

import { useMediaAttachments } from '../useMediaAttachments'

function makeFile(name = 'test.png', type = 'image/png', size = 128) {
  return new File([new Uint8Array(size)], name, { type, lastModified: 1000 })
}

describe('useMediaAttachments', () => {
  let createdCount = 0
  let revokedUrls = []

  beforeEach(() => {
    createdCount = 0
    revokedUrls = []
    mockUploadMediaImage.mockReset()
    mockValidateClientImage.mockReset()
    mockValidateClientImage.mockReturnValue(null)
    globalThis.URL.createObjectURL = vi.fn(() => `blob:mock/${++createdCount}`)
    globalThis.URL.revokeObjectURL = vi.fn((url) => revokedUrls.push(url))
  })

  afterEach(() => {
    cleanup()
  })

  it('uploads an image successfully and prevents duplicate media IDs', async () => {
    mockUploadMediaImage.mockResolvedValue({
      id: 'm-1',
      filename: 'test.png',
      mime_type: 'image/png',
      size_bytes: 128,
      width: 64,
      height: 64,
      status: 'ready',
    })

    const { result } = renderHook(() => useMediaAttachments('chat-1'))
    const file = makeFile()

    await act(async () => {
      await result.current.uploadImages([file], { conversationId: 'chat-1' })
      await result.current.uploadImages([file], { conversationId: 'chat-1' })
    })

    expect(result.current.currentImages).toHaveLength(1)
    expect(result.current.currentImages[0].id).toBe('m-1')
    expect(result.current.isUploading).toBe(false)
  })

  it('revokes object URL and sets error on upload failure', async () => {
    mockUploadMediaImage.mockRejectedValue(new Error('Upload rejected'))

    const { result } = renderHook(() => useMediaAttachments('chat-1'))

    await act(async () => {
      await result.current.uploadImages([makeFile('bad.png')], { conversationId: 'chat-1' })
    })

    expect(result.current.currentImages).toHaveLength(0)
    expect(result.current.currentError).toContain('Upload rejected')
    expect(revokedUrls).toEqual(['blob:mock/1'])
  })

  it('removes an attached image and revokes its preview URL', async () => {
    mockUploadMediaImage.mockResolvedValue({
      id: 'm-rm',
      filename: 'rm.png',
      mime_type: 'image/png',
      size_bytes: 128,
      width: 64,
      height: 64,
      status: 'ready',
    })

    const { result } = renderHook(() => useMediaAttachments('chat-1'))

    await act(async () => {
      await result.current.uploadImages([makeFile('rm.png')], { conversationId: 'chat-1' })
    })
    act(() => {
      result.current.removeImage('m-rm', 'chat-1')
    })

    expect(result.current.currentImages).toHaveLength(0)
    expect(revokedUrls).toContain('blob:mock/1')
  })

  it('isolates attachments across conversation switching', async () => {
    mockUploadMediaImage.mockResolvedValue({
      id: 'm-a',
      filename: 'a.png',
      mime_type: 'image/png',
      size_bytes: 128,
      width: 64,
      height: 64,
      status: 'ready',
    })

    const { result, rerender } = renderHook(
      ({ chatId }) => useMediaAttachments(chatId),
      { initialProps: { chatId: 'chat-A' } },
    )

    await act(async () => {
      await result.current.uploadImages([makeFile('a.png')], { conversationId: 'chat-A' })
    })
    expect(result.current.currentImages).toHaveLength(1)

    rerender({ chatId: 'chat-B' })
    expect(result.current.currentImages).toHaveLength(0)

    rerender({ chatId: 'chat-A' })
    expect(result.current.currentImages).toHaveLength(1)
  })

  it('revokes all URLs on clearAll (sign-out) and on unmount', async () => {
    mockUploadMediaImage
      .mockResolvedValueOnce({ id: 'm-1', filename: '1.png', mime_type: 'image/png', size_bytes: 10, width: 1, height: 1, status: 'ready' })
      .mockResolvedValueOnce({ id: 'm-2', filename: '2.png', mime_type: 'image/png', size_bytes: 10, width: 1, height: 1, status: 'ready' })

    const { result, unmount } = renderHook(() => useMediaAttachments('chat-1'))

    await act(async () => {
      await result.current.uploadImages([makeFile('1.png')], { conversationId: 'chat-1' })
    })
    act(() => {
      result.current.clearAll()
    })
    expect(result.current.currentImages).toHaveLength(0)
    expect(revokedUrls).toContain('blob:mock/1')

    await act(async () => {
      await result.current.uploadImages([makeFile('2.png')], { conversationId: 'chat-1' })
    })
    unmount()
    expect(revokedUrls).toContain('blob:mock/2')
  })
})
