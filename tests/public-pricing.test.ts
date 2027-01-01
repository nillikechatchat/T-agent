import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { BillingPlan } from '@/lib/billing'

const mocks = vi.hoisted(() => ({
  getBillingPlans: vi.fn(),
  getDefaultBillingPlan: vi.fn(),
}))

vi.mock('@/lib/billing', () => ({
  getBillingPlans: mocks.getBillingPlans,
  getDefaultBillingPlan: mocks.getDefaultBillingPlan,
}))

import { formatTokenQuota, getStarterPreviewPlan, toPublicPlans } from '@/lib/public-pricing'
import { GET } from '@/app/api/public/plans/route'

const plans: BillingPlan[] = [
  {
    id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0,
    monthlyTokenLimit: 50_000_000, priceCny: 99, stripePriceId: 'price_secret',
    stripePurchasable: true, trialDays: 7,
  },
  {
    id: 'free', name: '免费版', dailyTokenLimit: 200_000, dailyCostLimit: 5,
    monthlyTokenLimit: 0, priceCny: 0,
  },
]

describe('public pricing', () => {
  it('按价格升序并剔除内部字段', () => {
    const result = toPublicPlans(plans, { defaultPlanId: 'free' })
    expect(result.map((p) => p.id)).toEqual(['free', 'pro'])
    expect(result[1]).toEqual({
      id: 'pro', name: '专业版', priceCny: 99,
      dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 50_000_000,
      trialDays: 7, purchasable: true, isFree: false, isDefault: false,
    })
    expect(result[1]).not.toHaveProperty('stripePriceId')
    expect(result[0]).toMatchObject({ isFree: true, isDefault: true, purchasable: false })
  })

  it('格式化额度', () => {
    expect(formatTokenQuota(0)).toBe('不限')
    expect(formatTokenQuota(50_000_000)).toBe('50M tokens')
    expect(formatTokenQuota(1_500_000)).toBe('1.5M tokens')
    expect(formatTokenQuota(200_000)).toBe('200K tokens')
    expect(formatTokenQuota(500)).toBe('500 tokens')
  })

  it('未配置套餐时提供免费体验版用于公开转化', () => {
    const result = toPublicPlans([], { defaultPlanId: null })
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      id: getStarterPreviewPlan().id,
      name: '体验版',
      priceCny: 0,
      isFree: true,
      isDefault: true,
      purchasable: false,
    })
  })
})

describe('GET /api/public/plans', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getBillingPlans.mockReturnValue(plans)
    mocks.getDefaultBillingPlan.mockReturnValue(plans[1])
  })

  it('返回公开套餐与注册开关', async () => {
    process.env.ALLOW_SELF_REGISTRATION = 'true'
    process.env.REGISTRATION_REQUIRE_INVITE = 'false'
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.defaultPlanId).toBe('free')
    expect(body.registrationEnabled).toBe(true)
    expect(body.requiresInvite).toBe(false)
    expect(body.plans).toHaveLength(2)
    expect(JSON.stringify(body)).not.toContain('price_secret')
    delete process.env.ALLOW_SELF_REGISTRATION
    delete process.env.REGISTRATION_REQUIRE_INVITE
  })

  it('未配置套餐时返回体验版套餐', async () => {
    mocks.getBillingPlans.mockReturnValue([])
    mocks.getDefaultBillingPlan.mockReturnValue(null)
    const res = await GET()
    const body = await res.json()
    expect(body.plans).toHaveLength(1)
    expect(body.plans[0].id).toBe(getStarterPreviewPlan().id)
    expect(body.defaultPlanId).toBe(getStarterPreviewPlan().id)
  })
})
