import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  settingFindUnique: vi.fn(),
  settingUpsert: vi.fn(),
  settingFindMany: vi.fn(),
  settingUpdate: vi.fn(),
  setUserPlan: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    setting: {
      findUnique: mocks.settingFindUnique,
      upsert: mocks.settingUpsert,
      findMany: mocks.settingFindMany,
      update: mocks.settingUpdate,
    },
  },
}))

vi.mock('@/lib/billing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/billing')>()
  return { ...actual, setUserPlan: mocks.setUserPlan }
})

import {
  applySubscriptionStatus,
  billingAlertKey,
  cancelSubscriptionAtPeriodEnd,
  clearBillingAlerts,
  createStripeBillingPortalSession,
  createPaymentOrder,
  expireOverdueSubscriptions,
  findSubscriptionByStripeReference,
  findPlanByStripePrice,
  getSubscription,
  getPaymentOrder,
  getPaymentOrderForUser,
  isPaymentsEnabled,
  isAlipayEnabled,
  isPlanPurchasable,
  listTrialConversionAlerts,
  listOpenBillingAlerts,
  listSubscriptionReminders,
  markPaymentOrderPaid,
  paymentOrderKey,
  listPaymentRecords,
  listUserPaymentRecords,
  paymentRecordsToCsv,
  reactivateSubscription,
  recordStripePaymentFailure,
  resolveAlipayAmount,
  resolvePaymentOrderStatus,
  resolveWechatAmount,
  signAlipayParams,
  verifyAlipaySign,
  verifyWechatSignature,
  signWechatRequest,
  startPlanTrial,
  updatePaymentRecordStatus,
  resolvePlanForSubscription,
  saveSubscription,
  subscriptionKey,
} from '@/lib/payments'
import { createSign, generateKeyPairSync } from 'node:crypto'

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

  it('Stripe 客户门户需要已绑定的订阅客户', async () => {
    process.env.STRIPE_SECRET_KEY = 'sk_test'
    mocks.settingFindUnique.mockResolvedValue(null)
    const result = await createStripeBillingPortalSession('u1', 'http://localhost/?view=plans')
    expect(result).toMatchObject({
      ok: false,
      status: 409,
    })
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

  it('扫码支付订单可创建、查询并回写支付成功状态', async () => {
    mocks.settingUpsert.mockResolvedValue({})
    const created = await createPaymentOrder({
      outTradeNo: 'TG1',
      provider: 'alipay',
      userId: 'u1',
      planId: 'pro',
      amount: 39,
      months: 1,
      now: new Date('2027-01-01T00:00:00.000Z'),
    })
    expect(paymentOrderKey('TG1')).toBe('payment-order:TG1')
    expect(created).toMatchObject({
      outTradeNo: 'TG1',
      provider: 'alipay',
      status: 'pending',
      amount: 39,
      months: 1,
      expiresAt: '2027-01-01T00:30:00.000Z',
    })
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'payment-order:TG1' },
      create: expect.objectContaining({ category: 'payment-order' }),
    }))
    expect(resolvePaymentOrderStatus(created, new Date('2027-01-01T00:29:00.000Z'))).toBe('pending')
    expect(resolvePaymentOrderStatus(created, new Date('2027-01-01T00:31:00.000Z'))).toBe('expired')

    mocks.settingFindUnique.mockResolvedValue({ value: JSON.stringify(created) })
    await expect(getPaymentOrder('TG1')).resolves.toMatchObject({ outTradeNo: 'TG1' })
    await expect(getPaymentOrderForUser('TG1', 'u1')).resolves.toMatchObject({ userId: 'u1' })
    await expect(getPaymentOrderForUser('TG1', 'u2')).resolves.toBeNull()

    mocks.settingUpdate.mockResolvedValue({})
    const paid = await markPaymentOrderPaid({
      outTradeNo: 'TG1',
      tradeNo: 'alipay-trade-1',
      paidAt: '2027-01-01T00:05:00.000Z',
      userId: 'u1',
      now: new Date('2027-01-01T00:06:00.000Z'),
    })
    expect(paid).toMatchObject({
      status: 'paid',
      tradeNo: 'alipay-trade-1',
      paidAt: '2027-01-01T00:05:00.000Z',
    })
    expect(mocks.settingUpdate).toHaveBeenCalledWith({
      where: { key: 'payment-order:TG1' },
      data: { value: expect.stringContaining('"status":"paid"') },
    })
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

  it('past_due 宽限期内保留付费套餐而不是立即降级', async () => {
    mocks.settingFindUnique.mockResolvedValue(null)
    mocks.settingUpsert.mockResolvedValue({})
    const result = await applySubscriptionStatus({
      userId: 'u1',
      planId: 'pro',
      status: 'past_due',
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
      currentPeriodEnd: '2027-02-01T00:00:00.000Z',
    })
    expect(result).toEqual({ planId: 'pro', active: true })
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'pro')
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'subscription:u1' },
      update: { value: expect.stringContaining('"status":"past_due"') },
    }))
  })

  it('取消订阅回退默认套餐', async () => {
    mocks.settingUpsert.mockResolvedValue({})
    const result = await applySubscriptionStatus({ userId: 'u1', planId: 'pro', status: 'canceled' })
    expect(result).toEqual({ planId: 'free', active: false })
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'free')
  })

  it('周期末取消只记录标记并保留当前周期', async () => {
    delete process.env.STRIPE_SECRET_KEY
    mocks.settingFindUnique.mockResolvedValue({
      value: JSON.stringify({
        userId: 'u1',
        planId: 'pro',
        stripeCustomerId: '',
        stripeSubscriptionId: '',
        status: 'active',
        currentPeriodEnd: '2027-02-01T00:00:00.000Z',
        updatedAt: '2026-12-30T00:00:00.000Z',
      }),
    })
    mocks.settingUpsert.mockResolvedValue({})
    const result = await cancelSubscriptionAtPeriodEnd('u1', new Date('2026-12-30T00:00:00.000Z'))
    expect(result).toMatchObject({
      ok: true,
      currentPeriodEnd: '2027-02-01T00:00:00.000Z',
      stripeSynced: false,
    })
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'subscription:u1' },
      update: { value: expect.stringContaining('"cancelAtPeriodEnd":true') },
    }))
    expect(mocks.setUserPlan).not.toHaveBeenCalled()
  })

  it('无订阅或已结束订阅不可取消', async () => {
    mocks.settingFindUnique.mockResolvedValue(null)
    await expect(cancelSubscriptionAtPeriodEnd('u1')).resolves.toEqual({ ok: false, reason: '当前没有可取消的订阅' })

    mocks.settingFindUnique.mockResolvedValue({
      value: JSON.stringify({ userId: 'u1', planId: 'pro', status: 'canceled', currentPeriodEnd: null }),
    })
    const result = await cancelSubscriptionAtPeriodEnd('u1')
    expect(result.ok).toBe(false)
    expect(mocks.settingUpsert).not.toHaveBeenCalled()
  })

  it('恢复续费清除取消标记', async () => {
    delete process.env.STRIPE_SECRET_KEY
    mocks.settingFindUnique.mockResolvedValue({
      value: JSON.stringify({
        userId: 'u1',
        planId: 'pro',
        stripeCustomerId: '',
        stripeSubscriptionId: '',
        status: 'active',
        currentPeriodEnd: '2027-02-01T00:00:00.000Z',
        cancelAtPeriodEnd: true,
        canceledAt: '2026-12-30T00:00:00.000Z',
        updatedAt: '2026-12-30T00:00:00.000Z',
      }),
    })
    mocks.settingUpsert.mockResolvedValue({})
    const result = await reactivateSubscription('u1', new Date('2026-12-31T00:00:00.000Z'))
    expect(result).toMatchObject({ ok: true, stripeSynced: false })
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'subscription:u1' },
      update: { value: expect.stringContaining('"cancelAtPeriodEnd":false') },
    }))

    mocks.settingFindUnique.mockResolvedValue({
      value: JSON.stringify({ userId: 'u1', planId: 'pro', status: 'expired', currentPeriodEnd: null }),
    })
    expect((await reactivateSubscription('u1')).ok).toBe(false)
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

  it('欠费订阅在周期结束并超过宽限期后才降级', async () => {
    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'u1',
          planId: 'pro',
          status: 'past_due',
          currentPeriodEnd: '2027-01-01T00:00:00.000Z',
          updatedAt: '2026-12-30T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u2',
        value: JSON.stringify({
          userId: 'u2',
          planId: 'pro',
          status: 'unpaid',
          currentPeriodEnd: '2027-01-05T00:00:00.000Z',
          updatedAt: '2026-12-30T00:00:00.000Z',
        }),
      },
    ])
    mocks.settingUpsert.mockResolvedValue({})

    await expect(expireOverdueSubscriptions(new Date('2027-01-03T00:00:00.000Z'), 3)).resolves.toBe(0)
    expect(mocks.setUserPlan).not.toHaveBeenCalled()

    await expect(expireOverdueSubscriptions(new Date('2027-01-05T00:00:00.000Z'), 3)).resolves.toBe(1)
    expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'free')
    expect(mocks.setUserPlan).not.toHaveBeenCalledWith('u2', 'free')
  })

  it('订阅与试用到期前 7 天内生成提醒，过期或超出窗口不提醒', async () => {
    const now = new Date('2027-01-01T00:00:00.000Z')
    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'u1',
          planId: 'pro',
          status: 'active',
          currentPeriodEnd: '2027-01-04T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u2',
        value: JSON.stringify({
          userId: 'u2',
          planId: 'pro',
          status: 'trialing',
          currentPeriodEnd: '2027-01-03T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u3',
        value: JSON.stringify({
          userId: 'u3',
          planId: 'pro',
          status: 'active',
          currentPeriodEnd: '2026-12-30T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u4',
        value: JSON.stringify({
          userId: 'u4',
          planId: 'pro',
          status: 'canceled',
          currentPeriodEnd: '2027-01-03T00:00:00.000Z',
        }),
      },
    ])
    const reminders = await listSubscriptionReminders(now, 7)
    expect(reminders).toHaveLength(2)
    expect(reminders.find((item) => item.userId === 'u1')).toMatchObject({
      id: 'subscription-reminder-u1-2027-01-04',
      userId: 'u1',
      planId: 'pro',
      status: 'active',
      isTrial: false,
      daysLeft: 3,
      currentPeriodEnd: '2027-01-04T00:00:00.000Z',
    })
    expect(reminders.find((item) => item.userId === 'u2')).toMatchObject({
      userId: 'u2',
      status: 'trialing',
      isTrial: true,
      daysLeft: 2,
    })
  })

  it('损坏的订阅记录不会中断提醒生成', async () => {
    mocks.settingFindMany.mockResolvedValue([
      { key: 'subscription:bad', value: 'not-json' },
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'u1',
          planId: 'pro',
          status: 'active',
          currentPeriodEnd: '2027-01-02T00:00:00.000Z',
        }),
      },
    ])
    const reminders = await listSubscriptionReminders(new Date('2027-01-01T00:00:00.000Z'), 7)
    expect(reminders).toHaveLength(1)
    expect(reminders[0].userId).toBe('u1')
  })

  it('周期末取消的订阅提醒会标记 cancelAtPeriodEnd', async () => {
    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'u1',
          planId: 'pro',
          status: 'active',
          cancelAtPeriodEnd: true,
          currentPeriodEnd: '2027-01-03T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u2',
        value: JSON.stringify({
          userId: 'u2',
          planId: 'pro',
          status: 'active',
          currentPeriodEnd: '2027-01-03T00:00:00.000Z',
        }),
      },
    ])
    const reminders = await listSubscriptionReminders(new Date('2027-01-01T00:00:00.000Z'), 7)
    expect(reminders.find((item) => item.userId === 'u1')).toMatchObject({ cancelAtPeriodEnd: true })
    expect(reminders.find((item) => item.userId === 'u2')).toMatchObject({ cancelAtPeriodEnd: false })
  })

  it('试用结束前与刚结束时生成转化提醒', async () => {
    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'u1',
          planId: 'pro',
          status: 'trialing',
          currentPeriodEnd: '2027-01-03T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u2',
        value: JSON.stringify({
          userId: 'u2',
          planId: 'pro',
          status: 'trialing',
          currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        }),
      },
      {
        key: 'subscription:u3',
        value: JSON.stringify({
          userId: 'u3',
          planId: 'pro',
          status: 'active',
          currentPeriodEnd: '2027-01-02T00:00:00.000Z',
        }),
      },
    ])
    const alerts = await listTrialConversionAlerts(new Date('2027-01-01T00:00:00.000Z'), 3)
    expect(alerts).toHaveLength(2)
    expect(alerts.find((item) => item.userId === 'u1')).toMatchObject({
      daysLeft: 2,
      isExpired: false,
    })
    expect(alerts.find((item) => item.userId === 'u2')).toMatchObject({
      daysLeft: 0,
      isExpired: true,
    })
  })

  it('支付宝渠道可用性取决于密钥配置与套餐金额', () => {
    const env = { ALIPAY_APP_ID: 'app', ALIPAY_PRIVATE_KEY: 'key' } as unknown as NodeJS.ProcessEnv
    const original = process.env
    process.env = { ...env } as NodeJS.ProcessEnv
    try {
      expect(isAlipayEnabled()).toBe(true)
      expect(resolveAlipayAmount({ id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 39 })).toBe(39)
      expect(resolveAlipayAmount({ id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, alipayAmount: 49 })).toBe(49)
      expect(resolveAlipayAmount({ id: 'free', name: '免费版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0 })).toBeNull()
      expect(isPlanPurchasable({ id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 39 }, 'alipay')).toBe(true)
    } finally {
      process.env = original
    }
  })

  it('支付宝 RSA2 签名可被对应公钥验签', () => {
    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const privateKey = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const params = { app_id: 'app-1', method: 'alipay.trade.precreate', charset: 'utf-8', timestamp: '2026-12-30 10:00:00' }
    const sign = signAlipayParams(params, privateKey)
    expect(sign.length).toBeGreaterThan(20)
    expect(verifyAlipaySign({ ...params, sign }, publicKey)).toBe(true)
    expect(verifyAlipaySign({ ...params, sign }, publicKey.replace('A', 'B'))).toBe(false)
  })

  it('微信支付金额按分取整且回调验签依赖平台证书', async () => {
    expect(resolveWechatAmount({ id: 'pro', name: '专业版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0, priceCny: 39.9 })).toBe(3990)
    expect(resolveWechatAmount({ id: 'free', name: '免费版', dailyTokenLimit: 0, dailyCostLimit: 0, monthlyTokenLimit: 0 })).toBeNull()

    const pair = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const publicKey = pair.publicKey.export({ type: 'spki', format: 'pem' }).toString()
    const privateKey = pair.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
    const originalEnv = process.env
    process.env = { ...originalEnv, WECHAT_PAY_PUBLIC_KEY: publicKey, WECHAT_PAY_PRIVATE_KEY: privateKey } as NodeJS.ProcessEnv
    // 自签自验：签名用私钥，验签用同一对公钥
    try {
      const signature = createSign('RSA-SHA256').update('1\nn\n{}\n', 'utf8').sign(privateKey, 'base64')
      expect(verifyWechatSignature({ timestamp: '1', nonce: 'n', body: '{}', signature, serial: 'serial' })).toBe(true)
      expect(verifyWechatSignature({ timestamp: '1', nonce: 'n', body: '{"x":1}', signature, serial: 'serial' })).toBe(false)
      expect(signWechatRequest({ method: 'POST', url: '/v3/pay/transactions/native', timestamp: '1', nonce: 'n', body: '{}' }).length).toBeGreaterThan(20)
    } finally {
      process.env = originalEnv
    }
  })

  it('套餐试用仅可开启一次并写入 trialing 订阅', async () => {
    const original = process.env
    process.env = {
      ...original,
      BILLING_PLANS: JSON.stringify([
        { id: 'pro', name: '专业版', priceCny: 39, trialDays: 7 },
        { id: 'free', name: '免费版' },
      ]),
    } as NodeJS.ProcessEnv
    try {
      mocks.settingFindUnique.mockResolvedValue(null)
      mocks.settingUpsert.mockResolvedValue({})
      const first = await startPlanTrial('u1', 'pro', new Date('2026-12-30T00:00:00.000Z'))
      expect(first.ok).toBe(true)
      expect(mocks.setUserPlan).toHaveBeenCalledWith('u1', 'pro')
      expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
        where: { key: 'trial:used:u1' },
      }))

      mocks.settingFindUnique.mockResolvedValue({ value: '{}' })
      const second = await startPlanTrial('u1', 'pro')
      expect(second).toEqual({ ok: false, reason: '每个账号仅可试用一次' })

      const unsupported = await startPlanTrial('u2', 'free')
      expect(unsupported.ok).toBe(false)
    } finally {
      process.env = original
    }
  })

  it('人工对账可更新支付流水状态并保留备注', async () => {
    mocks.settingFindUnique.mockResolvedValue({
      key: 'stripe:paid:1',
      value: JSON.stringify({
        id: 'stripe:paid:1', provider: 'stripe', userId: 'u1', planId: 'pro',
        amount: 39, tradeNo: '1', status: 'paid', createdAt: '2026-12-30T00:00:00.000Z',
      }),
    })
    mocks.settingUpdate.mockResolvedValue({})
    const updated = await updatePaymentRecordStatus('stripe:paid:1', 'refunded', '客服退款')
    expect(updated).toMatchObject({ status: 'refunded', note: '客服退款', tradeNo: '1' })
    expect(mocks.settingUpdate).toHaveBeenCalledWith({
      where: { key: 'stripe:paid:1' },
      data: { value: expect.stringContaining('"status":"refunded"') },
    })

    mocks.settingFindUnique.mockResolvedValue({ key: 'bad', value: 'not-json' })
    await expect(updatePaymentRecordStatus('bad', 'closed')).resolves.toBeNull()
  })

  it('用户支付流水按 userId 过滤并可导出 CSV', async () => {
    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'stripe:paid:1',
        value: JSON.stringify({
          id: 'stripe:paid:1', provider: 'stripe', userId: 'u1', planId: 'pro',
          amount: 39, tradeNo: '1', status: 'paid', createdAt: '2026-12-30T00:00:00.000Z', note: 'a,b',
        }),
        updatedAt: new Date('2026-12-30T00:00:00.000Z'),
      },
      {
        key: 'alipay:paid:2',
        value: JSON.stringify({
          id: 'alipay:paid:2', provider: 'alipay', userId: 'u2', planId: 'pro',
          amount: 49, tradeNo: '2', status: 'paid', createdAt: '2026-12-29T00:00:00.000Z',
        }),
        updatedAt: new Date('2026-12-29T00:00:00.000Z'),
      },
    ])
    const records = await listUserPaymentRecords('u1', 10)
    expect(records).toHaveLength(1)
    expect(records[0].tradeNo).toBe('1')
    const filtered = await listPaymentRecords(10, { status: 'paid', provider: 'stripe' })
    expect(filtered).toHaveLength(1)
    expect(filtered[0].userId).toBe('u1')
    const csv = paymentRecordsToCsv(records)
    expect(csv.startsWith('\uFEFF')).toBe(true)
    expect(csv).toContain('"a,b"')
  })

  it('Stripe 扣款失败写入账单告警并可按客户或订阅反查用户', async () => {
    mocks.settingUpsert.mockResolvedValue({})
    const alert = await recordStripePaymentFailure({
      userId: 'u1',
      subscriptionId: 'sub_1',
      invoiceId: 'in_1',
      amount: 39,
    })
    expect(billingAlertKey('u1', 'sub_1', 'in_1')).toBe('billing-alert:u1:sub_1')
    expect(alert).toMatchObject({
      id: 'billing-alert:u1:sub_1',
      userId: 'u1',
      subscriptionId: 'sub_1',
      invoiceId: 'in_1',
      amount: 39,
      status: 'open',
      type: 'payment_failed',
    })
    expect(mocks.settingUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { key: 'billing-alert:u1:sub_1' },
      create: expect.objectContaining({ category: 'billing-alert' }),
    }))

    mocks.settingFindMany.mockResolvedValue([
      {
        key: 'subscription:u1',
        value: JSON.stringify({
          userId: 'u1',
          planId: 'pro',
          stripeCustomerId: 'cus_1',
          stripeSubscriptionId: 'sub_1',
          status: 'past_due',
        }),
      },
      { key: 'subscription:bad', value: 'not-json' },
    ])
    await expect(findSubscriptionByStripeReference({ customerId: 'cus_1' })).resolves.toMatchObject({
      userId: 'u1',
      record: { stripeSubscriptionId: 'sub_1' },
    })
    await expect(findSubscriptionByStripeReference({ subscriptionId: 'sub_1' })).resolves.toMatchObject({
      userId: 'u1',
    })
    await expect(findSubscriptionByStripeReference({})).resolves.toBeNull()
  })

  it('账单告警按用户隔离、过滤已恢复记录并支持按订阅清理', async () => {
    const open = {
      id: 'billing-alert:u1:sub_1',
      provider: 'stripe',
      type: 'payment_failed',
      userId: 'u1',
      subscriptionId: 'sub_1',
      message: '扣款失败',
      status: 'open',
      createdAt: '2027-01-01T00:00:00.000Z',
      updatedAt: '2027-01-01T00:00:00.000Z',
    }
    const resolved = {
      ...open,
      id: 'billing-alert:u1:sub_old',
      subscriptionId: 'sub_old',
      status: 'resolved',
    }
    const otherUser = {
      ...open,
      id: 'billing-alert:u2:sub_2',
      userId: 'u2',
      subscriptionId: 'sub_2',
    }
    mocks.settingFindMany.mockResolvedValue([
      { key: open.id, value: JSON.stringify(open) },
      { key: resolved.id, value: JSON.stringify(resolved) },
      { key: otherUser.id, value: JSON.stringify(otherUser) },
    ])
    const alerts = await listOpenBillingAlerts('u1')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({ id: open.id, status: 'open' })

    mocks.settingUpdate.mockResolvedValue({})
    await expect(clearBillingAlerts('u1', 'sub_1')).resolves.toBe(1)
    expect(mocks.settingUpdate).toHaveBeenCalledWith({
      where: { key: open.id },
      data: { value: expect.stringContaining('"status":"resolved"') },
    })
  })
})
