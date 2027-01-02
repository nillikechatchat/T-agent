import { afterEach, describe, expect, it, vi } from 'vitest'
import { QUOTA_EXCEEDED_EVENT } from '@/lib/quota-events'
import { api, apiFetch } from '@/lib/api'

describe('client api unified responses', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('redirects to login when apiFetch receives 401', async () => {
    const assign = vi.fn()
    vi.stubGlobal('window', {
      location: { pathname: '/', href: 'http://localhost/', assign },
      dispatchEvent: vi.fn(),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}', { status: 401 })))

    const res = await apiFetch('/api/conversations/c1/export')
    expect(res.status).toBe(401)
    expect(assign).not.toHaveBeenCalled()
    expect(vi.mocked(window.location).href).toBe('/login')
  })

  it('dispatches quota exceeded event when apiFetch receives 429 quota body', async () => {
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', {
      location: { pathname: '/', href: 'http://localhost/', assign: vi.fn() },
      dispatchEvent,
    })
    const quota = { enabled: true, unlimited: false, tokensUsed: 10, tokensLimit: 10, costUsed: 0, costLimit: 1, resetAt: '2027-01-01' }
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      code: 'USAGE_QUOTA_EXCEEDED',
      error: '配额已用完',
      quota,
    }), { status: 429 })))

    const res = await apiFetch('/api/chat/upload', { method: 'POST' })
    expect(res.status).toBe(429)
    expect(dispatchEvent).toHaveBeenCalledTimes(1)
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent<{ message: string; source?: string }>
    expect(event.type).toBe(QUOTA_EXCEEDED_EVENT)
    expect(event.detail.message).toBe('配额已用完')
  })

  it('keeps api() error message without dispatching duplicate quota events', async () => {
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', {
      location: { pathname: '/', href: 'http://localhost/', assign: vi.fn() },
      dispatchEvent,
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: '请求过于频繁，请在 12 秒后重试',
    }), {
      status: 429,
      headers: { 'Retry-After': '12' },
    })))

    await expect(api('/api/knowledge')).rejects.toThrow('12 秒后重试')
    expect(dispatchEvent).not.toHaveBeenCalled()
  })
})
