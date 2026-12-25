import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFrom = vi.fn()
vi.mock('../supabase', () => ({
  supabase: {
    from: (...args) => mockFrom(...args),
  },
}))

import { fetchUserConversations, linkMessageMedia } from '../database'

describe('database.js', () => {
  beforeEach(() => {
    mockFrom.mockReset()
  })

  it('loads conversations cleanly even when message_media query fails (S2-A)', async () => {
    const onMediaError = vi.fn()
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    mockFrom.mockImplementation((table) => {
      if (table === 'Conversations') {
        return {
          select: () => ({
            eq: () => ({
              order: async () => ({
                data: [{ id: 10, created_at: '2026-12-25T00:00:00Z', title: 'Chat A', user_id: 'u1' }],
                error: null,
              }),
            }),
          }),
        }
      }
      if (table === 'Messages') {
        return {
          select: () => ({
            in: () => ({
              order: async () => ({
                data: [{ id: 99, created_at: '2026-12-25T00:00:01Z', role: 'user', content: 'Hi', conversation_id: 10 }],
                error: null,
              }),
            }),
          }),
        }
      }
      if (table === 'message_media') {
        return {
          select: () => ({
            in: () => ({
              order: async () => ({
                data: null,
                error: { message: 'INTERNAL_PG_ERROR_SECRET' },
              }),
            }),
          }),
        }
      }
      throw new Error(`Unexpected table: ${table}`)
    })

    const result = await fetchUserConversations('u1', { onMediaError })
    expect(result).toHaveLength(1)
    expect(result[0].messages).toHaveLength(1)
    expect(result[0].messages[0].content).toBe('Hi')
    expect(onMediaError).toHaveBeenCalledTimes(1)
    expect(onMediaError.mock.calls[0][0]).not.toContain('INTERNAL_PG_ERROR_SECRET')
    warnSpy.mockRestore()
  })

  it('deduplicates mediaIds and uses idempotent upsert with retry (S2-B)', async () => {
    const upsertMock = vi
      .fn()
      .mockResolvedValueOnce({ error: { code: '53300', message: 'temporary overload' } })
      .mockResolvedValueOnce({ error: null })

    mockFrom.mockReturnValue({ upsert: upsertMock })

    const res = await linkMessageMedia('u1', 42, ['m1', 'm1', 'm2'], {
      maxAttempts: 3,
      retryDelayMs: 0,
    })

    expect(res).toEqual({ linked: 2 })
    expect(upsertMock).toHaveBeenCalledTimes(2)
    expect(upsertMock.mock.calls[0][0]).toEqual([
      { message_id: 42, media_id: 'm1', user_id: 'u1', sort_order: 0 },
      { message_id: 42, media_id: 'm2', user_id: 'u1', sort_order: 1 },
    ])
    expect(upsertMock.mock.calls[0][1]).toEqual({
      onConflict: 'message_id,media_id',
      ignoreDuplicates: true,
    })
  })

  it('does not retry on permanent DB error codes (42501)', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const upsertMock = vi.fn().mockResolvedValue({ error: { code: '42501', message: 'RLS denied' } })
    mockFrom.mockReturnValue({ upsert: upsertMock })

    await expect(
      linkMessageMedia('u1', 42, ['m1'], { maxAttempts: 3, retryDelayMs: 0 }),
    ).rejects.toThrow('permissions or invalid reference')

    expect(upsertMock).toHaveBeenCalledTimes(1)
    warnSpy.mockRestore()
  })
})
