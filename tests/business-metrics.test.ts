import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  getBusinessMetrics: vi.fn(),
  requireSession: vi.fn(),
  userFindMany: vi.fn(),
  settingFindMany: vi.fn(),
  listPaymentRecords: vi.fn(),
  listSubscriptionRecords: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: {
    user: { findMany: mocks.userFindMany },
    setting: { findMany: mocks.settingFindMany },
  },
}))
vi.mock('@/lib/payments', () => ({
  listPaymentRecords: mocks.listPaymentRecords,
  listSubscriptionRecords: mocks.listSubscriptionRecords,
}))
vi.mock('@/lib/business-metrics', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/business-metrics')>()
  return { ...actual, getBusinessMetrics: mocks.getBusinessMetrics }
})

import { computeBusinessMetrics, type BusinessMetricsInput } from '@/lib/business-metrics'
import type { PaymentRecord, SubscriptionRecord } from '@/lib/payments'
import { GET } from '@/app/api/admin/business-metrics/route'

const now = new Date('2027-02-10T12:00:00.000Z')

function subscription(overrides: Record<string, unknown> = {}) {
  return {
    userId: 'u1',
    planId: 'pro',
    stripeCustomerId: '',
    stripeSubscriptionId: '',
    status: 'active',
    currentPeriodEnd: null,
    updatedAt: '2027-02-01T00:00:00.000Z',
    ...overrides,
  }
}

function payment(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    provider: 'stripe',
    userId: 'u1',
    planId: 'pro',
    amount: 99,
    tradeNo: 't1',
    status: 'paid',
    createdAt: '2027-02-05T00:00:00.000Z',
    ...overrides,
  }
}

function input(overrides: Partial<BusinessMetricsInput> = {}): BusinessMetricsInput {
  return {
    users: [
      { id: 'u1', username: 'alice', createdAt: new Date('2027-01-01T00:00:00.000Z') },
      { id: 'u2', username: 'bob', createdAt: new Date('2027-02-08T00:00:00.000Z') },
      { id: 'u3', username: 'carol', createdAt: new Date('2026-06-01T00:00:00.000Z') },
    ],
    subscriptions: [
      subscription({ userId: 'u1', planId: 'pro', status: 'active' }),
      subscription({ userId: 'u2', planId: 'teams', status: 'active' }),
      subscription({ userId: 'u3', planId: 'pro', status: 'past_due' }),
      subscription({ userId: 'u4', planId: 'pro', status: 'trialing' }),
      subscription({ userId: 'u5', planId: 'pro', status: 'canceled', canceledAt: '2027-02-02T00:00:00.000Z' }),
      subscription({ userId: 'u6', planId: 'pro', status: 'canceled', canceledAt: '2026-01-01T00:00:00.000Z' }),
    ] as unknown as SubscriptionRecord[],
    payments: [
      payment(),
      payment({ id: 'p2', userId: 'u2', amount: 199, createdAt: '2027-02-09T00:00:00.000Z' }),
      payment({ id: 'p3', userId: 'u1', amount: 50, createdAt: '2026-12-01T00:00:00.000Z' }),
      payment({ id: 'p4', userId: 'u2', amount: 20, status: 'refunded', createdAt: '2027-02-06T00:00:00.000Z' }),
    ] as unknown as PaymentRecord[],
    promoCodes: [
      { code: 'LAUNCH20', usedCount: 2, maxUses: 10 },
      { code: 'OLD', usedCount: 5, maxUses: 5 },
      { code: 'OFF', usedCount: 0, maxUses: 1, disabled: true },
    ],
    promoRedemptions: [
      { code: 'LAUNCH20', userId: 'u1', redeemedAt: '2027-02-01T00:00:00.000Z' },
      { code: 'LAUNCH20', userId: 'u2', redeemedAt: '2027-02-03T00:00:00.000Z' },
    ],
    funnelEvents: [
      { date: '2027-02-05', kind: 'upgrade_hint_impression', count: 40 },
      { date: '2027-02-05', kind: 'upgrade_hint_click', count: 10 },
      { date: '2027-02-05', kind: 'plan_viewed', count: 8 },
      { date: '2027-02-06', kind: 'checkout_started', count: 6 },
      { date: '2027-02-07', kind: 'checkout_completed', count: 3 },
    ],
    trialStartedCount: 4,
    plans: [
      { id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 99 },
      { id: 'teams', name: '团队版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 299 },
    ],
    now,
    windowDays: 30,
    ...overrides,
  }
}

describe('computeBusinessMetrics', () => {
  it('computes revenue window, conversion, MRR and plan breakdown', () => {
    const metrics = computeBusinessMetrics(input())
    expect(metrics.windowDays).toBe(30)
    expect(metrics.users).toEqual({ total: 3, newInWindow: 1, paying: 2, conversionRate: 0.6667 })
    expect(metrics.revenue).toMatchObject({
      windowCny: 298,
      paidOrdersInWindow: 2,
      refundedInWindowCny: 20,
      arpuCny: 99.33,
      arppuCny: 149,
    })
    expect(metrics.mrrCny).toBe(398)
    expect(metrics.arrCny).toBe(4776)
    expect(metrics.atRiskMrrCny).toBe(99)
    expect(metrics.atRiskSubscriptions).toEqual([
      {
        userId: 'u3', username: 'carol', planId: 'pro', planName: '专业版',
        status: 'past_due', mrrCny: 99, currentPeriodEnd: null,
      },
    ])
    expect(metrics.subscriptions).toEqual({ active: 2, trialing: 1, pastDue: 1, canceledInWindow: 1 })
    expect(metrics.planBreakdown).toEqual([
      { planId: 'teams', name: '团队版', subscribers: 1, mrrCny: 299 },
      { planId: 'pro', name: '专业版', subscribers: 1, mrrCny: 99 },
    ])
    expect(metrics.trial).toEqual({ started: 4, converted: 3, conversionRate: 0.75 })
    expect(metrics.promos).toEqual({ codes: 3, activeCodes: 1, redemptions: 2, redemptionRate: 0.125 })
    expect(metrics.funnel).toEqual({
      upgradeHintImpressions: 40,
      upgradeHintClicks: 10,
      planViewed: 8,
      checkoutStarted: 6,
      checkoutCompleted: 3,
      clickThroughRate: 0.25,
      checkoutStartRate: 0.6,
      checkoutCompletionRate: 0.5,
    })
  })

  it('fills the daily revenue series and clamps window days', () => {
    const metrics = computeBusinessMetrics(input({ windowDays: 500 }))
    expect(metrics.windowDays).toBe(365)
    const last = metrics.dailyRevenue[metrics.dailyRevenue.length - 1]
    expect(last.date).toBe('2027-02-10')
    expect(metrics.dailyRevenue.find((entry) => entry.date === '2027-02-05')).toMatchObject({ amountCny: 99, orders: 1 })
    const short = computeBusinessMetrics(input({ windowDays: 0 }))
    expect(short.windowDays).toBe(1)
    expect(short.dailyRevenue).toHaveLength(1)
  })

  it('handles zero users and missing plans without producing NaN', () => {
    const metrics = computeBusinessMetrics(input({
      users: [],
      payments: [],
      subscriptions: [],
      promoCodes: [],
      promoRedemptions: [],
      trialStartedCount: 0,
      plans: [],
    }))
    expect(metrics.users.conversionRate).toBe(0)
    expect(metrics.revenue.arpuCny).toBe(0)
    expect(metrics.revenue.arppuCny).toBe(0)
    expect(metrics.mrrCny).toBe(0)
    expect(metrics.trial.conversionRate).toBe(0)
    expect(metrics.planBreakdown).toEqual([])
  })
})

describe('GET /api/admin/business-metrics', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.getBusinessMetrics.mockResolvedValue({ mrrCny: 99, windowDays: 30 })
  })

  it('rejects non-admin users', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/admin/business-metrics'))
    expect(res.status).toBe(403)
    expect(mocks.getBusinessMetrics).not.toHaveBeenCalled()
  })

  it('returns metrics with the requested window', async () => {
    const res = await GET(new NextRequest('http://localhost/api/admin/business-metrics?days=7'))
    expect(res.status).toBe(200)
    expect((await res.json()).metrics.mrrCny).toBe(99)
    expect(mocks.getBusinessMetrics).toHaveBeenCalledWith({ windowDays: 7 })
  })

  it('falls back to 30 days for invalid input', async () => {
    await GET(new NextRequest('http://localhost/api/admin/business-metrics?days=abc'))
    expect(mocks.getBusinessMetrics).toHaveBeenCalledWith({ windowDays: 30 })
  })
})
