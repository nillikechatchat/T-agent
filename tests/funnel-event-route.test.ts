import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  rateLimit: vi.fn(),
  recordFunnelEvent: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/funnel-events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/funnel-events')>()
  return { ...actual, recordFunnelEvent: mocks.recordFunnelEvent }
})

import { POST } from '@/app/api/billing/funnel-event/route'

function request(body: unknown) {
  return new NextRequest('http://localhost/api/billing/funnel-event', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('POST /api/billing/funnel-event', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { kind: 'upgrade_hint_click' } })
    mocks.recordFunnelEvent.mockResolvedValue(true)
  })

  it('记录合法客户端事件', async () => {
    const res = await POST(request({ kind: 'upgrade_hint_click' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, recorded: true })
    expect(mocks.recordFunnelEvent).toHaveBeenCalledWith('upgrade_hint_click')
  })

  it('拒绝非法 kind', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { kind: 'checkout_started' } })
    const res = await POST(request({ kind: 'checkout_started' }))
    expect(res.status).toBe(400)
    expect(mocks.recordFunnelEvent).not.toHaveBeenCalled()
  })

  it('未登录返回会话错误', async () => {
    mocks.requireSession.mockResolvedValue({
      ok: false,
      response: Response.json({ error: '未登录' }, { status: 401 }),
    })
    const res = await POST(request({ kind: 'plan_viewed' }))
    expect(res.status).toBe(401)
  })

  it('触发限流时直接返回限流响应', async () => {
    mocks.rateLimit.mockResolvedValue(Response.json({ error: 'too many' }, { status: 429 }))
    const res = await POST(request({ kind: 'plan_viewed' }))
    expect(res.status).toBe(429)
    expect(mocks.recordFunnelEvent).not.toHaveBeenCalled()
  })
})
