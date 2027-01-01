import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import type { BusinessMetrics } from '@/lib/business-metrics'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getBusinessMetrics: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/business-metrics', () => ({ getBusinessMetrics: mocks.getBusinessMetrics }))

import { businessMetricsToCsv } from '@/lib/business-metrics-csv'
import { GET } from '@/app/api/admin/business-metrics/export/route'

const metrics = {
  generatedAt: '2027-03-01T00:00:00.000Z',
  windowDays: 30,
  users: { total: 10, newInWindow: 2, paying: 3, conversionRate: 0.3 },
  subscriptions: { active: 2, trialing: 1, pastDue: 1, canceledInWindow: 0 },
  revenue: { windowCny: 500, paidOrdersInWindow: 3, refundedInWindowCny: 0, arpuCny: 50, arppuCny: 166.67 },
  mrrCny: 398,
  arrCny: 4776,
  atRiskMrrCny: 99,
  atRiskSubscriptions: [
    { userId: 'u3', username: 'carol, jr', planId: 'pro', planName: '专业版', status: 'past_due', mrrCny: 99, currentPeriodEnd: '2027-03-05T00:00:00.000Z' },
  ],
  trial: { started: 2, converted: 1, conversionRate: 0.5 },
  promos: { codes: 1, activeCodes: 1, redemptions: 1, redemptionRate: 1 },
  funnel: {
    upgradeHintImpressions: 10, upgradeHintClicks: 2, planViewed: 1,
    checkoutStarted: 1, checkoutCompleted: 1,
    clickThroughRate: 0.2, checkoutStartRate: 0.5, checkoutCompletionRate: 1,
  },
  planBreakdown: [{ planId: 'pro', name: '专业版', subscribers: 1, mrrCny: 99 }],
  dailyRevenue: [{ date: '2027-03-01', amountCny: 99, orders: 1 }],
} as BusinessMetrics

describe('business metrics csv', () => {
  it('exports BOM, sections and escapes CSV cells', () => {
    const csv = businessMetricsToCsv(metrics)
    expect(csv.charCodeAt(0)).toBe(0xFEFF)
    expect(csv).toContain('经营指标概览')
    expect(csv).toContain('MRR(CNY),398')
    expect(csv).toContain('套餐结构')
    expect(csv).toContain('每日收入')
    expect(csv).toContain('"carol, jr"')
    expect(csv).toContain('欠费风险订阅')
  })
})

describe('GET /api/admin/business-metrics/export', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.getBusinessMetrics.mockResolvedValue(metrics)
  })

  it('rejects non-admin users', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/admin/business-metrics/export'))
    expect(res.status).toBe(403)
  })

  it('returns a csv attachment for the requested window', async () => {
    const res = await GET(new NextRequest('http://localhost/api/admin/business-metrics/export?days=7'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/csv')
    expect(res.headers.get('content-disposition')).toContain('t-agent-business-metrics-')
    expect(await res.text()).toContain('经营指标概览')
    expect(mocks.getBusinessMetrics).toHaveBeenCalledWith({ windowDays: 7 })
  })
})
