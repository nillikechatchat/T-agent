import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  createStripeBillingPortalSession: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({
  createStripeBillingPortalSession: mocks.createStripeBillingPortalSession,
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { POST } from '@/app/api/billing/portal/route'

function request() {
  return new NextRequest('http://localhost/api/billing/portal', {
    method: 'POST',
    headers: { 'user-agent': 'vitest' },
  })
}

describe('POST /api/billing/portal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.APP_URL
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.createStripeBillingPortalSession.mockResolvedValue({
      ok: true,
      url: 'https://billing.stripe.com/session/1',
    })
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('returns 409 when the user has no Stripe subscription', async () => {
    mocks.createStripeBillingPortalSession.mockResolvedValue({
      ok: false,
      reason: '当前账号没有可管理的 Stripe 订阅',
      status: 409,
    })
    const res = await POST(request())
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: '当前账号没有可管理的 Stripe 订阅' })
  })

  it('creates a portal session and returns the redirect URL', async () => {
    const res = await POST(request())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ url: 'https://billing.stripe.com/session/1' })
    expect(mocks.createStripeBillingPortalSession).toHaveBeenCalledWith('u1', 'http://localhost/?view=plans')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.portal_opened',
      userId: 'u1',
    }))
  })
})
