import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'

const mockGetSignedUrl = vi.fn()
vi.mock('../../../lib/media', () => ({
  getMediaSignedUrl: (...args) => mockGetSignedUrl(...args),
}))

import { MessageImages } from '../MessageImages'

describe('MessageImages', () => {
  beforeEach(() => {
    mockGetSignedUrl.mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  it('renders signed URL image after loading', async () => {
    mockGetSignedUrl.mockResolvedValue({ signed_url: 'https://example.com/signed.png', expires_in: 300 })
    render(<MessageImages media={[{ id: 'm-1', filename: 'photo.png' }]} />)
    const img = await screen.findByAltText('photo.png')
    expect(img.getAttribute('src')).toBe('https://example.com/signed.png')
  })

  it('shows unavailable + Retry button on failure and retries cleanly', async () => {
    mockGetSignedUrl
      .mockRejectedValueOnce(new Error('network error'))
      .mockResolvedValueOnce({ signed_url: 'https://example.com/recovered.png', expires_in: 300 })

    render(<MessageImages media={[{ id: 'm-2', filename: 'broken.png' }]} />)

    expect(await screen.findByText('Image unavailable')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      const img = screen.getByAltText('broken.png')
      expect(img.getAttribute('src')).toBe('https://example.com/recovered.png')
    })
  })

  it('refreshes signed URL once on img error (expired URL)', async () => {
    mockGetSignedUrl
      .mockResolvedValueOnce({ signed_url: 'https://example.com/expired.png', expires_in: 300 })
      .mockResolvedValueOnce({ signed_url: 'https://example.com/fresh.png', expires_in: 300 })

    render(<MessageImages media={[{ id: 'm-3', filename: 'exp.png' }]} />)
    const img = await screen.findByAltText('exp.png')
    fireEvent.error(img)

    await waitFor(() => {
      expect(screen.getByAltText('exp.png').getAttribute('src')).toBe('https://example.com/fresh.png')
    })
  })
})
