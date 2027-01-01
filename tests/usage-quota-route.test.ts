import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  checkUsageQuota: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))

vi.mock('@/lib/usage-quota', () => ({
  checkUsageQuota: mocks.checkUsageQuota,
}))

import { GET } from '@/app/api/usage/quota/route'

function request() {
  return new NextRequest('http://localhost/api/usage/quota')
}

const session = { ok: true, userId: 'u1', role: 'user', username: 'alice' }

describe('GET /api/usage/quota', () => {
  beforeEach(() => {
    mocks.requireSession.mockReset()
    mocks.checkUsageQuota.mockReset()
  })

  it('未登录时返回鉴权响应', async () => {
    mocks.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 401 }),
    })
    const res = await GET(request())
    expect(res.status).toBe(401)
    expect(mocks.checkUsageQuota).not.toHaveBeenCalled()
  })

  it('未超限时返回配额状态', async () => {
    mocks.requireSession.mockResolvedValue(session)
    mocks.checkUsageQuota.mockResolvedValue({
      ok: true,
      status: { enabled: true, unlimited: false, tokensUsed: 10, tokensLimit: 100, costUsed: 0, costLimit: 0, resetAt: '2027-01-02T16:00:00.000Z' },
    })
    const res = await GET(request())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.exceeded).toBe(false)
    expect(body.quota.tokensUsed).toBe(10)
    expect(mocks.checkUsageQuota).toHaveBeenCalledWith('u1', 'user')
  })

  it('超限时返回 429 并带原因', async () => {
    mocks.requireSession.mockResolvedValue(session)
    mocks.checkUsageQuota.mockResolvedValue({
      ok: false,
      status: { enabled: true, unlimited: false, tokensUsed: 100, tokensLimit: 100, costUsed: 0, costLimit: 0, resetAt: '2027-01-02T16:00:00.000Z' },
      message: '今日 token 用量已达上限',
    })
    const res = await GET(request())
    expect(res.status).toBe(429)
    const body = await res.json()
    expect(body.exceeded).toBe(true)
    expect(body.error).toContain('今日 token 用量已达上限')
  })
})
