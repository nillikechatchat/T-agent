import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  startPlanTrial: vi.fn(),
  readJsonBody: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({ startPlanTrial: mocks.startPlanTrial }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { POST } from '@/app/api/billing/trial/route'

function postRequest() {
  return new NextRequest('http://localhost/api/billing/trial', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('POST /api/billing/trial', () => {
  const originalEnv = process.env
  afterAll(() => {
    process.env = originalEnv
  })
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = {
      ...originalEnv,
      BILLING_PLANS: JSON.stringify([{ id: 'pro', name: '专业版', trialDays: 7 }]),
    } as NodeJS.ProcessEnv
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { planId: 'pro' } })
    mocks.startPlanTrial.mockResolvedValue({ ok: true, trialEndsAt: '2027-01-07T00:00:00.000Z' })
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('开启试用成功并写审计', async () => {
    const res = await POST(postRequest())
    expect(res.status).toBe(200)
    expect(mocks.startPlanTrial).toHaveBeenCalledWith('u1', 'pro')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.trial_started',
      userId: 'u1',
    }))
  })

  it('重复试用返回 409 且不写审计', async () => {
    mocks.startPlanTrial.mockResolvedValue({ ok: false, reason: '每个账号仅可试用一次' })
    const res = await POST(postRequest())
    expect(res.status).toBe(409)
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })

  it('未知套餐返回 400', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { planId: 'nope' } })
    const res = await POST(postRequest())
    expect(res.status).toBe(400)
    expect(mocks.startPlanTrial).not.toHaveBeenCalled()
  })

  it('不支持试用的套餐返回 400', async () => {
    process.env.BILLING_PLANS = JSON.stringify([
      { id: 'pro', name: '专业版', trialDays: 7 },
      { id: 'teams', name: '团队版', priceCny: 299 },
    ]) as unknown as string
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { planId: 'teams' } })
    const res = await POST(postRequest())
    expect(res.status).toBe(400)
    expect(mocks.startPlanTrial).not.toHaveBeenCalled()
  })
})
