import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  userPreferenceFindUnique: vi.fn(),
  userPreferenceUpsert: vi.fn(),
  agentRunFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    userPreference: {
      findUnique: mocks.userPreferenceFindUnique,
      upsert: mocks.userPreferenceUpsert,
    },
    agentRun: { findMany: mocks.agentRunFindMany },
  },
}))

import {
  billingSummaryToCsv,
  formatMonth,
  getBillingPlans,
  getBillingSummary,
  getDefaultBillingPlan,
  getUserPlan,
  resolveBillingPlan,
  resolveQuotaConfigForPlan,
  setUserPlan,
} from '@/lib/billing'

const PLANS_ENV = {
  BILLING_PLANS: JSON.stringify([
    { id: 'free', name: '免费版', dailyTokenLimit: 1000, dailyCostLimit: 0, monthlyTokenLimit: 0 },
    { id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 5, monthlyTokenLimit: 100000 },
  ]),
  BILLING_DEFAULT_PLAN: 'free',
  USAGE_QUOTA_TZ_OFFSET_MIN: '480',
} as unknown as NodeJS.ProcessEnv

describe('billing plans', () => {
  it('解析套餐配置并忽略非法条目', () => {
    const plans = getBillingPlans(PLANS_ENV)
    expect(plans).toHaveLength(2)
    expect(plans[0]).toMatchObject({ id: 'free', name: '免费版', dailyTokenLimit: 1000 })
    const purchaseEnv = {
      BILLING_PLANS: JSON.stringify([
        { id: 'pro', name: '专业版', priceCny: 99, stripePurchasable: false, alipayPurchasable: true, wechatPurchasable: true },
      ]),
    } as unknown as NodeJS.ProcessEnv
    expect(getBillingPlans(purchaseEnv)[0]).toMatchObject({
      priceCny: 99,
      stripePurchasable: false,
      alipayPurchasable: true,
      wechatPurchasable: true,
    })
    expect(getBillingPlans({ BILLING_PLANS: 'not-json' } as unknown as NodeJS.ProcessEnv).map((p) => p.id)).toEqual(['starter-preview'])
    expect(getBillingPlans({ BILLING_PLANS: '[{"name":"x"}]' } as unknown as NodeJS.ProcessEnv).map((p) => p.id)).toEqual(['starter-preview'])
  })

  it('默认套餐与回退规则', () => {
    expect(getDefaultBillingPlan(PLANS_ENV)?.id).toBe('free')
    expect(resolveBillingPlan('pro', PLANS_ENV)?.id).toBe('pro')
    expect(resolveBillingPlan('unknown', PLANS_ENV)?.id).toBe('free')
    expect(resolveBillingPlan('pro', {} as NodeJS.ProcessEnv)?.id).toBe('starter-preview')
  })

  it('套餐转换为配额配置，未配置套餐时回退全局环境变量', () => {
    const free = resolveBillingPlan('free', PLANS_ENV)
    expect(resolveQuotaConfigForPlan(free, PLANS_ENV)).toEqual({
      dailyTokenLimit: 1000,
      dailyCostLimit: 0,
      tzOffsetMinutes: 480,
    })
    const fallback = resolveQuotaConfigForPlan(null, {
      USAGE_DAILY_TOKEN_LIMIT: '200',
    } as unknown as NodeJS.ProcessEnv)
    expect(fallback.dailyTokenLimit).toBe(200)
  })
})

describe('user plan persistence', () => {
  beforeEach(() => {
    mocks.userPreferenceFindUnique.mockReset()
    mocks.userPreferenceUpsert.mockReset()
  })

  it('读取用户套餐（JSON 字符串）', async () => {
    mocks.userPreferenceFindUnique.mockResolvedValue({ value: '"pro"' })
    const plan = await getUserPlan('u1', PLANS_ENV)
    expect(plan?.id).toBe('pro')
    expect(mocks.userPreferenceFindUnique).toHaveBeenCalledWith({
      where: { userId_key: { userId: 'u1', key: 'billing.plan' } },
    })
  })

  it('未设置套餐时回退默认套餐', async () => {
    mocks.userPreferenceFindUnique.mockResolvedValue(null)
    expect((await getUserPlan('u1', PLANS_ENV))?.id).toBe('free')
  })

  it('设置套餐写入 UserPreference', async () => {
    await setUserPlan('u1', 'pro')
    expect(mocks.userPreferenceUpsert).toHaveBeenCalledWith({
      where: { userId_key: { userId: 'u1', key: 'billing.plan' } },
      create: { userId: 'u1', key: 'billing.plan', value: '"pro"' },
      update: { value: '"pro"' },
    })
  })
})

describe('billing summary', () => {
  beforeEach(() => {
    mocks.userPreferenceFindUnique.mockReset()
    mocks.agentRunFindMany.mockReset()
  })

  it('按日聚合用量并计算合计', async () => {
    mocks.userPreferenceFindUnique.mockResolvedValue({ value: '"pro"' })
    mocks.agentRunFindMany.mockResolvedValue([
      { inputTokens: 10, outputTokens: 5, cost: 0.1, createdAt: new Date('2027-01-02T01:00:00Z') },
      { inputTokens: 20, outputTokens: 10, cost: 0.2, createdAt: new Date('2027-01-02T09:00:00Z') },
      { inputTokens: 1, outputTokens: 1, cost: 0.01, createdAt: new Date('2027-01-03T09:00:00Z') },
    ])
    const summary = await getBillingSummary('u1', '2027-01', PLANS_ENV)
    expect(summary).not.toBeNull()
    expect(summary?.runs).toBe(3)
    expect(summary?.totalTokens).toBe(47)
    expect(summary?.cost).toBeCloseTo(0.31)
    expect(summary?.daily).toEqual([
      { date: '2027-01-02', runs: 2, tokens: 45, cost: 0.30000000000000004 },
      { date: '2027-01-03', runs: 1, tokens: 2, cost: 0.01 },
    ])
    const where = mocks.agentRunFindMany.mock.calls[0][0].where
    expect(where.agent).toEqual({ createdBy: 'u1' })
    expect(where.createdAt.gte.toISOString()).toBe('2027-01-01T00:00:00.000Z')
    expect(where.createdAt.lt.toISOString()).toBe('2027-02-01T00:00:00.000Z')
  })

  it('非法月份返回 null', async () => {
    expect(await getBillingSummary('u1', '2027-13', PLANS_ENV)).toBeNull()
    expect(await getBillingSummary('u1', 'bad', PLANS_ENV)).toBeNull()
  })

  it('CSV 导出包含明细与合计', async () => {
    mocks.userPreferenceFindUnique.mockResolvedValue({ value: '"free"' })
    mocks.agentRunFindMany.mockResolvedValue([
      { inputTokens: 100, outputTokens: 50, cost: 0.5, createdAt: new Date('2027-01-02T01:00:00Z') },
    ])
    const summary = await getBillingSummary('u1', '2027-01', PLANS_ENV)
    const csv = billingSummaryToCsv(summary!)
    expect(csv.split('\n')[0]).toBe('date,runs,tokens,cost_cny')
    expect(csv).toContain('2027-01-02,1,150,0.5000')
    expect(csv).toContain('total,1,150,0.5000')
  })

  it('formatMonth 输出 UTC 年月', () => {
    expect(formatMonth(new Date('2027-03-15T00:00:00Z'))).toBe('2027-03')
  })
})
