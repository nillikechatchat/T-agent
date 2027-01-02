import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ loggerError: vi.fn(), fetch: vi.fn() }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { callBridge } from '@/lib/matrix-proxy'

describe('matrix bridge error sanitization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', mocks.fetch)
  })

  it('hides bridge base URL and underlying fetch errors from clients', async () => {
    mocks.fetch.mockRejectedValue(new Error('connect ECONNREFUSED 127.0.0.1:3004'))
    await expect(callBridge('/api/matrix/login', { method: 'POST' })).rejects.toThrow(
      'Matrix Bridge 服务暂不可用'
    )
    try {
      await callBridge('/api/matrix/login', { method: 'POST' })
    } catch (error) {
      expect((error as Error).message).not.toContain('127.0.0.1:3004')
    }
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it('clamps upstream error text and preserves errcode/status', async () => {
    mocks.fetch.mockResolvedValue(new Response(
      JSON.stringify({ error: 'x'.repeat(500), errcode: 'M_FORBIDDEN' }),
      { status: 403 }
    ))
    await expect(callBridge('/api/matrix/send')).rejects.toMatchObject({
      message: 'Matrix Bridge 请求失败，请稍后重试',
      errcode: 'M_FORBIDDEN',
      status: 403,
    })
  })
})
