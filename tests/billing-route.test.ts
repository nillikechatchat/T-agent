import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getBillingSummary: vi.fn(),
  getBillingPlans: vi.fn(),
  getUserPlan: vi.fn(),
  setUserPlan: vi.fn(),
  readJsonBody: vi.fn(),
  userFindUnique: vi.fn(),
  settingFindUnique: vi.fn(),
  settingFindMany: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/billing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/billing')>()
  return {
    ...actual,
    getBillingSummary: mocks.getBillingSummary,
    getBillingPlans: mocks.getBillingPlans,
    getUserPlan: mocks.getUserPlan,
    setUserPlan: mocks.setUserPlan,
  }
})
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))
vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: mocks.userFindUnique },
    setting: { findUnique: mocks.settingFindUnique, findMany: mocks.settingFindMany, upsert: vi.fn() },
  },
}))

import { GET, POST } from '@/app/api/billing/route'

const adminSession = { ok: true, userId: 'admin1', role: 'admin', username: 'admin' }
const userSession = { ok: true, userId: 'u1', role: 'user', username: 'alice' }

function getRequest(url: string) {
  return new NextRequest(url)
}

function postRequest(body: unknown) {
  return new NextRequest('http://localhost/api/billing', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('GET /api/billing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.recordAudit.mockResolvedValue(undefined)
    mocks.settingFindUnique.mockResolvedValue(null)
    mocks.settingFindMany.mockResolvedValue([])
  })

  it('返回当月账单与可选套餐', async () => {
    mocks.requireSession.mockResolvedValue(userSession)
    mocks.getBillingSummary.mockResolvedValue({
      plan: { id: 'free', name: '免费版', dailyTokenLimit: 1000, dailyCostLimit: 0, monthlyTokenLimit: 0 },
      userId: 'u1',
      month: '2027-01',
      runs: 1,
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
      cost: 0.1,
      daily: [],
      generatedAt: '2027-01-02T00:00:00.000Z',
    })
    mocks.getBillingPlans.mockReturnValue([
      { id: 'free', name: '免费版', dailyTokenLimit: 1000, dailyCostLimit: 0, monthlyTokenLimit: 0 },
    ])

    const res = await GET(getRequest('http://localhost/api/billing?month=2027-01'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.summary.totalTokens).toBe(15)
    expect(body.plans).toHaveLength(1)
    expect(body.billingAlerts).toEqual([])
    expect(body.canManageStripeBilling).toBe(false)
    expect(body.trial).toEqual({ used: false, eligible: false, planId: null, days: 0 })
    expect(mocks.getBillingSummary).toHaveBeenCalledWith('u1', '2027-01')
  })

  it('存在可试用套餐且未试用过时返回可试用状态', async () => {
    mocks.requireSession.mockResolvedValue(userSession)
    mocks.getBillingSummary.mockResolvedValue({
      plan: { id: 'free', name: '免费版', dailyTokenLimit: 1000, dailyCostLimit: 0, monthlyTokenLimit: 0 },
      userId: 'u1',
      month: '2027-01',
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      cost: 0,
      daily: [],
      generatedAt: '2027-01-02T00:00:00.000Z',
    })
    mocks.getBillingPlans.mockReturnValue([
      { id: 'free', name: '免费版', dailyTokenLimit: 1000, dailyCostLimit: 0, monthlyTokenLimit: 0 },
      { id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 100000, trialDays: 7 },
    ])
    const res = await GET(getRequest('http://localhost/api/billing?month=2027-01'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.trial).toEqual({ used: false, eligible: true, planId: 'pro', days: 7 })
  })

  it('已试用过时不再显示可试用', async () => {
    mocks.requireSession.mockResolvedValue(userSession)
    mocks.getBillingSummary.mockResolvedValue({
      plan: { id: 'free', name: '免费版', dailyTokenLimit: 1000, dailyCostLimit: 0, monthlyTokenLimit: 0 },
      userId: 'u1',
      month: '2027-01',
      runs: 0,
      inputTokens: 0,
      outputTokens: 0,
      totalTokens: 0,
      cost: 0,
      daily: [],
      generatedAt: '2027-01-02T00:00:00.000Z',
    })
    mocks.getBillingPlans.mockReturnValue([
      { id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 100000, trialDays: 7 },
    ])
    mocks.settingFindUnique.mockResolvedValue({ key: 'trial:used:u1' })
    const res = await GET(getRequest('http://localhost/api/billing?month=2027-01'))
    const body = await res.json()
    expect(body.trial).toEqual({ used: true, eligible: false, planId: null, days: 7 })
  })

  it('非法月份返回 400', async () => {
    mocks.requireSession.mockResolvedValue(userSession)
    mocks.getBillingSummary.mockResolvedValue(null)
    const res = await GET(getRequest('http://localhost/api/billing?month=bad'))
    expect(res.status).toBe(400)
  })
})

describe('POST /api/billing', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('普通用户不能改套餐', async () => {
    mocks.requireSession.mockResolvedValue(userSession)
    const res = await POST(postRequest({ userId: 'u1', planId: 'pro' }))
    expect(res.status).toBe(403)
    expect(mocks.setUserPlan).not.toHaveBeenCalled()
  })

  it('管理员设置套餐成功', async () => {
    mocks.requireSession.mockResolvedValue(adminSession)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { userId: 'u1', planId: 'pro' } })
    mocks.getBillingPlans.mockReturnValue([{ id: 'pro', name: '专业版' }])
    mocks.userFindUnique.mockResolvedValue({ id: 'u1' })
    mocks.setUserPlan.mockResolvedValue(undefined)
    mocks.getUserPlan.mockResolvedValue({ id: 'pro', name: '专业版' })

    const res = await POST(postRequest({ userId: 'u1', planId: 'pro' }))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.plan.id).toBe('pro')
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'pro')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.plan_changed',
      resource: 'user:u1',
    }))
  })

  it('未知套餐返回 400', async () => {
    mocks.requireSession.mockResolvedValue(adminSession)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { userId: 'u1', planId: 'nope' } })
    mocks.getBillingPlans.mockReturnValue([{ id: 'pro', name: '专业版' }])
    const res = await POST(postRequest({ userId: 'u1', planId: 'nope' }))
    expect(res.status).toBe(400)
  })

  it('用户不存在返回 404', async () => {
    mocks.requireSession.mockResolvedValue(adminSession)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { userId: 'missing', planId: 'pro' } })
    mocks.getBillingPlans.mockReturnValue([{ id: 'pro', name: '专业版' }])
    mocks.userFindUnique.mockResolvedValue(null)
    const res = await POST(postRequest({ userId: 'missing', planId: 'pro' }))
    expect(res.status).toBe(404)
  })
})
