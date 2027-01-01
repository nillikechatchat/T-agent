import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  getUpgradeHint: vi.fn(),
  requireSession: vi.fn(),
  getSubscription: vi.fn(),
  checkUsageQuota: vi.fn(),
  getBillingSummary: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({ db: { agentRun: { aggregate: vi.fn() } } }))
vi.mock('@/lib/payments', () => ({
  getSubscription: mocks.getSubscription,
  listTrialConversionAlerts: vi.fn(),
  isPaymentsEnabled: vi.fn(() => false),
  isPlanPurchasable: vi.fn(() => false),
}))
vi.mock('@/lib/usage-quota', () => ({
  checkUsageQuota: mocks.checkUsageQuota,
}))
vi.mock('@/lib/billing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/billing')>()
  return { ...actual, getBillingSummary: mocks.getBillingSummary }
})
vi.mock('@/lib/upgrade-hints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/upgrade-hints')>()
  return { ...actual, getUpgradeHint: mocks.getUpgradeHint }
})

import { resolveUpgradeHint, type UpgradeHintInput } from '@/lib/upgrade-hints'
import { GET } from '@/app/api/billing/upgrade-hint/route'
import type { UsageQuotaStatus } from '@/lib/usage-quota'
import type { SubscriptionRecord } from '@/lib/payments'
import type { BillingPlan } from '@/lib/billing'

const now = new Date('2027-02-10T12:00:00.000Z')

const plans: BillingPlan[] = [
  { id: 'free', name: '免费版', dailyTokenLimit: 100000, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 0 },
  { id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 99 },
  { id: 'teams', name: '团队版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 299 },
]

function quota(overrides: Partial<UsageQuotaStatus> = {}): UsageQuotaStatus {
  return {
    enabled: true,
    unlimited: false,
    tokensUsed: 1000,
    tokensLimit: 100000,
    costUsed: 0,
    costLimit: 0,
    resetAt: '2027-02-11T00:00:00.000Z',
    planId: 'free',
    planName: '免费版',
    ...overrides,
  }
}

function subscription(overrides: Partial<SubscriptionRecord> = {}): SubscriptionRecord {
  return {
    userId: 'u1',
    planId: 'free',
    stripeCustomerId: '',
    stripeSubscriptionId: '',
    status: 'expired',
    currentPeriodEnd: null,
    updatedAt: '2027-02-01T00:00:00.000Z',
    ...overrides,
  }
}

function input(overrides: Partial<UpgradeHintInput> = {}): UpgradeHintInput {
  return {
    role: 'user',
    quota: quota(),
    subscription: subscription(),
    plans,
    now,
    ...overrides,
  }
}

describe('resolveUpgradeHint', () => {
  it('returns null for admins or when no paid plan exists', () => {
    expect(resolveUpgradeHint(input({ role: 'admin' }))).toBeNull()
    expect(resolveUpgradeHint(input({ plans: [plans[0]] }))).toBeNull()
  })

  it('prioritizes exhausted daily quota and recommends the cheapest upgrade', () => {
    const hint = resolveUpgradeHint(input({
      quota: quota({ tokensUsed: 100000, tokensLimit: 100000 }),
    }))
    expect(hint).toMatchObject({
      tone: 'error',
      planId: 'pro',
      planName: '专业版',
      priceCny: 99,
    })
    expect(hint?.title).toContain('额度已用尽')
  })

  it('detects monthly quota exhaustion', () => {
    const hint = resolveUpgradeHint(input({
      quota: quota({
        planId: 'pro',
        monthlyTokensUsed: 50000000,
        monthlyTokenLimit: 50000000,
      }),
    }))
    expect(hint?.tone).toBe('error')
    expect(hint?.planId).toBe('teams')
    expect(hint?.desc).toContain('本月')
  })

  it('prioritizes expired trials over near-limit warnings', () => {
    const hint = resolveUpgradeHint(input({
      quota: quota({ tokensUsed: 90000, tokensLimit: 100000 }),
      trialExpired: true,
      subscription: subscription({ status: 'trialing', planId: 'pro', currentPeriodEnd: '2027-02-01T00:00:00.000Z' }),
    }))
    expect(hint).toMatchObject({ tone: 'error', planId: 'pro' })
    expect(hint?.title).toContain('试用')
  })

  it('warns when quota is near the limit', () => {
    const hint = resolveUpgradeHint(input({
      quota: quota({ tokensUsed: 85000, tokensLimit: 100000 }),
    }))
    expect(hint?.tone).toBe('warning')
    expect(hint?.desc).toContain('85%')
    expect(hint?.planId).toBe('pro')
  })

  it('warns when a trial is ending soon', () => {
    const hint = resolveUpgradeHint(input({
      quota: quota({ planId: 'pro' }),
      subscription: subscription({ status: 'trialing', planId: 'pro', currentPeriodEnd: '2027-02-13T12:00:00.000Z' }),
      trialEndsAt: '2027-02-13T12:00:00.000Z',
    }))
    expect(hint?.tone).toBe('warning')
    expect(hint?.title).toContain('3 天')
    expect(hint?.planId).toBe('teams')
  })

  it('nudges free users toward the first paid plan', () => {
    const hint = resolveUpgradeHint(input())
    expect(hint).toMatchObject({ tone: 'info', planId: 'pro', planName: '专业版' })
  })

  it('stays quiet for healthy paid subscribers', () => {
    const hint = resolveUpgradeHint(input({
      quota: quota({ planId: 'pro' }),
      subscription: subscription({ status: 'active', planId: 'pro' }),
    }))
    expect(hint).toBeNull()
  })

  it('routes users to admin contact when no payment channel can sell the target plan', () => {
    const hint = resolveUpgradeHint(input({ purchasablePlanIds: [] }))
    expect(hint).toMatchObject({
      id: 'billing-unavailable:pro',
      tone: 'info',
      planId: 'pro',
      cta: '联系管理员',
    })
    expect(hint?.desc).toContain('联系管理员')
  })

  it('offers trial CTA when online payment is disabled but the target plan has a trial', () => {
    const trialPlans: BillingPlan[] = plans.map((plan) =>
      plan.id === 'pro' ? { ...plan, trialDays: 7 } : plan,
    )
    const hint = resolveUpgradeHint(input({ plans: trialPlans, purchasablePlanIds: [] }))
    expect(hint).toMatchObject({
      id: 'trial-available:pro',
      cta: '查看套餐',
      planId: 'pro',
    })
    expect(hint?.desc).toContain('7 天免费试用')
  })

  it('still surfaces the current plan when it is already the top tier', () => {
    const hint = resolveUpgradeHint(input({
      quota: quota({ planId: 'teams', tokensUsed: 100000, tokensLimit: 100000 }),
      subscription: subscription({ status: 'active', planId: 'teams' }),
    }))
    expect(hint?.planId).toBe('teams')
    expect(hint?.tone).toBe('error')
  })
})

describe('GET /api/billing/upgrade-hint', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getUpgradeHint.mockResolvedValue({ id: 'quota-near:1', tone: 'warning' })
    mocks.getSubscription.mockResolvedValue(null)
    mocks.checkUsageQuota.mockResolvedValue(null)
    mocks.getBillingSummary.mockResolvedValue(null)
  })

  it('returns the hint for the current user', async () => {
    const res = await GET(new NextRequest('http://localhost/api/billing/upgrade-hint'))
    expect(res.status).toBe(200)
    expect((await res.json()).hint).toMatchObject({ tone: 'warning' })
    expect(mocks.getUpgradeHint).toHaveBeenCalledWith('u1', 'user', expect.any(Date))
  })

  it('returns usage and upgrade context even without an active hint', async () => {
    mocks.getUpgradeHint.mockResolvedValue(null)
    mocks.getSubscription.mockResolvedValue({ planId: 'pro', status: 'active' })
    mocks.checkUsageQuota.mockResolvedValue({
      status: {
        planId: 'pro',
        tokensUsed: 400,
        tokensLimit: 1000,
        costUsed: 2,
        costLimit: 10,
        monthlyTokensUsed: 900,
        monthlyTokenLimit: 10000,
        resetAt: '2027-02-11T00:00:00.000Z',
      },
    })
    mocks.getBillingSummary.mockResolvedValue({
      month: '2027-02',
      runs: 12,
      totalTokens: 900,
      cost: 4.5,
    })

    const res = await GET(new NextRequest('http://localhost/api/billing/upgrade-hint'))
    const data = await res.json()

    expect(data.hint).toBeNull()
    expect(data.usage).toMatchObject({
      month: '2027-02',
      totalTokens: 900,
      totalCost: 4.5,
      runs: 12,
      dailyTokens: 400,
      dailyTokensLimit: 1000,
      monthlyTokensUsed: 900,
      monthlyTokensLimit: 10000,
      planId: 'pro',
    })
    expect(data.paymentsEnabled).toBe(false)
  })

  it('passes through unauthenticated responses', async () => {
    mocks.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const res = await GET(new NextRequest('http://localhost/api/billing/upgrade-hint'))
    expect(res.status).toBe(401)
    expect(mocks.getUpgradeHint).not.toHaveBeenCalled()
  })
})
