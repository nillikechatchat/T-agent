import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  settingFindUnique: vi.fn(),
  settingUpsert: vi.fn(),
  settingFindMany: vi.fn(),
  setUserPlan: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    setting: {
      findUnique: mocks.settingFindUnique,
      upsert: mocks.settingUpsert,
      findMany: mocks.settingFindMany,
    },
  },
}))

vi.mock('@/lib/billing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/billing')>()
  return { ...actual, setUserPlan: mocks.setUserPlan }
})

import {
  applySubscriptionStatus,
  expireOverdueSubscriptions,
  findPlanByStripePrice,
  getSubscription,
  isPaymentsEnabled,
  resolvePlanForSubscription,
  saveSubscription,
  subscriptionKey,
} from '@/lib/payments'

const PLANS_ENV = {
  BILLING_PLANS: JSON.stringify([
    { id: 'free', name: '免费版', dailyTokenLimit: 1000 },
    { id: 'pro', name: '专业版', dailyTokenLimit: 0, stripePriceId: 'price_pro' },
  ]),
  BILLING_DEFAULT_PLAN: 'free',
} as unknown as NodeJS.ProcessEnv

describe('payments helpers', () => {
  const originalEnv = process.env
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, ...PLANS_ENV }
  })

  it('未配置 STRIPE_SECRET_KEY 时支付关闭', () => {
    delete process.env.STRIPE_SECRET_KEY
    expect(isPaymentsEnabled()).toBe(false)
    process.env.STRIPE_SECRET_KEY = 'sk_test'
    expect(isPaymentsEnabled()).toBe(true)
  })

  it('订阅存储键与读取容错', async () => {
    expect(subscriptionKey('u1')).toBe('subscription:u1')
    mocks.settingFindUnique.mockResolvedValue({ value: JSON.stringify({ userId: 'u1', planId: 'pro' }) })
    expect((await getSubscription('u1'))?.planId).toBe('pro')
    mocks.settingFindUnique.mockResolvedValue({ value: 'bad-json' })
    expect(await getSubscription('u1')).toBeNull()
  })

  it('保存订阅记录 upsert Setting', async () => {
    mocks.settingUpsert.mockResolvedValue({})
    await saveSubscription({
      userId: 'u1',
      planId: 'pro',
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
      status: 'active',
      currentPeriodEnd: null,
      updatedAt: '2027-01-01T00:00:00.000Z',
    })
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'subscription:u1' },
      create: expect.objectContaining({ category: 'subscription' }),
    }))
  })

  it('按 Stripe Price ID 或 planId 解析套餐', () => {
    expect(findPlanByStripePrice('price_pro')?.id).toBe('pro')
    expect(findPlanByStripePrice('price_unknown')).toBeNull()
    expect(resolvePlanForSubscription('pro', null)?.id).toBe('pro')
    expect(resolvePlanForSubscription(undefined, 'price_pro')?.id).toBe('pro')
    expect(resolvePlanForSubscription('missing', 'price_pro')?.id).toBe('pro')
  })

  it('active 订阅生效并写入套餐', async () => {
    mocks.settingUpsert.mockResolvedValue({})
    const result = await applySubscriptionStatus({
      userId: 'u1',
      planId: 'pro',
      status: 'active',
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
    })
    expect(result).toEqual({ planId: 'pro', active: true })
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'pro')
  })

  it('取消订阅回退默认套餐', async () => {
    mocks.settingUpsert.mockResolvedValue({})
    const result = await applySubscriptionStatus({ userId: 'u1', planId: 'pro', status: 'canceled' })
    expect(result).toEqual({ planId: 'free', active: false })
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'free')
  })

  it('active 但套餐不存在时跳过', async () => {
    const result = await applySubscriptionStatus({ userId: 'u1', planId: 'ghost', status: 'active' })
    expect(result).toBeNull()
    expect(mocks.setUserPlan).not.toHaveBeenCalled()
  })

  it('订阅到期超过宽限期后回退默认套餐', async () => {
    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'u1',
          planId: 'pro',
          stripeCustomerId: 'cus_1',
          stripeSubscriptionId: 'sub_1',
          status: 'active',
          currentPeriodEnd: '2027-01-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        }),
      },
    ])
    mocks.settingUpsert.mockResolvedValue({})
    const count = await expireOverdueSubscriptions(new Date('2027-01-10T00:00:00.000Z'), 3)
    expect(count).toBe(1)
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'free')
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'subscription:u1' },
      update: { value: expect.stringContaining('"status":"expired"') },
    }))
  })

  it('宽限期内或已取消的订阅不改动', async () => {
    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'subscription:u2',
        value: JSON.stringify({
          userId: 'u2',
          planId: 'pro',
          status: 'active',
          currentPeriodEnd: '2027-01-09T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u3',
        value: JSON.stringify({
          userId: 'u3',
          planId: 'pro',
          status: 'canceled',
          currentPeriodEnd: '2026-01-01T00:00:00.000Z',
        }),
      },
    ])
    const count = await expireOverdueSubscriptions(new Date('2027-01-10T00:00:00.000Z'), 3)
    expect(count).toBe(0)
    expect(mocks.setUserPlan).not.toHaveBeenCalled()
  })
})
