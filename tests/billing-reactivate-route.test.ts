import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  reactivateSubscription: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({ reactivateSubscription: mocks.reactivateSubscription }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { POST } from '@/app/api/billing/reactivate/route'

function postRequest() {
  return new NextRequest('http://localhost/api/billing/reactivate', { method: 'POST' })
}

describe('POST /api/billing/reactivate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.reactivateSubscription.mockResolvedValue({
      ok: true,
      currentPeriodEnd: '2027-02-01T00:00:00.000Z',
      stripeSynced: true,
    })
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('恢复成功并写审计', async () => {
    const res = await POST(postRequest())
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data).toMatchObject({ ok: true, cancelAtPeriodEnd: false, stripeSynced: true })
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.subscription_reactivated',
      userId: 'u1',
    }))
  })

  it('已过期订阅返回 409 且不写审计', async () => {
    mocks.reactivateSubscription.mockResolvedValue({ ok: false, reason: '订阅状态为 expired，无法恢复' })
    const res = await POST(postRequest())
    expect(res.status).toBe(409)
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })
})
