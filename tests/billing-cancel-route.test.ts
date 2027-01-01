import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  cancelSubscriptionAtPeriodEnd: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({ cancelSubscriptionAtPeriodEnd: mocks.cancelSubscriptionAtPeriodEnd }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { POST } from '@/app/api/billing/cancel/route'

function postRequest() {
  return new NextRequest('http://localhost/api/billing/cancel', { method: 'POST' })
}

describe('POST /api/billing/cancel', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.cancelSubscriptionAtPeriodEnd.mockResolvedValue({
      ok: true,
      currentPeriodEnd: '2027-02-01T00:00:00.000Z',
      stripeSynced: true,
    })
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('取消成功并写审计', async () => {
    const res = await POST(postRequest())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toMatchObject({ ok: true, cancelAtPeriodEnd: true, stripeSynced: true })
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.subscription_canceled',
      userId: 'u1',
    }))
  })

  it('无订阅返回 409 且不写审计', async () => {
    mocks.cancelSubscriptionAtPeriodEnd.mockResolvedValue({ ok: false, reason: '当前没有可取消的订阅' })
    const res = await POST(postRequest())
    expect(res.status).toBe(409)
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })
})
