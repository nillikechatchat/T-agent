import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  getStripeClient: vi.fn(),
  isPaymentsEnabled: vi.fn(),
  applySubscriptionStatus: vi.fn(),
  recordStripePayment: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/payments', () => ({
  getStripeClient: mocks.getStripeClient,
  isPaymentsEnabled: mocks.isPaymentsEnabled,
  applySubscriptionStatus: mocks.applySubscriptionStatus,
  recordStripePayment: mocks.recordStripePayment,
}))

import { POST as checkoutPost } from '@/app/api/payments/stripe/checkout/route'
import { POST as webhookPost } from '@/app/api/payments/stripe/webhook/route'

function postRequest(url: string, headers: Record<string, string> = {}) {
  return new NextRequest(url, { method: 'POST', headers })
}

describe('Stripe checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.isPaymentsEnabled.mockReturnValue(true)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { planId: 'pro' } })
  })

  it('未配置支付渠道返回 503', async () => {
    mocks.isPaymentsEnabled.mockReturnValue(false)
    const res = await checkoutPost(postRequest('http://localhost/api/payments/stripe/checkout'))
    expect(res.status).toBe(503)
  })

  it('未知套餐返回 400', async () => {
    process.env.BILLING_PLANS = JSON.stringify([{ id: 'pro', name: '专业版', stripePriceId: 'price_pro' }])
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { planId: 'nope' } })
    mocks.getStripeClient.mockResolvedValue({ checkout: { sessions: { create: vi.fn() } } })
    const res = await checkoutPost(postRequest('http://localhost/api/payments/stripe/checkout'))
    expect(res.status).toBe(400)
  })

  it('创建 Checkout 会话并返回 url', async () => {
    process.env.BILLING_PLANS = JSON.stringify([{ id: 'pro', name: '专业版', stripePriceId: 'price_pro' }])
    const create = vi.fn().mockResolvedValue({ url: 'https://checkout.stripe.com/x', id: 'cs_1' })
    mocks.getStripeClient.mockResolvedValue({ checkout: { sessions: { create } } })
    const res = await checkoutPost(postRequest('http://localhost/api/payments/stripe/checkout'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.url).toBe('https://checkout.stripe.com/x')
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      mode: 'subscription',
      line_items: [{ price: 'price_pro', quantity: 1 }],
      client_reference_id: 'u1',
    }))
  })
})

describe('Stripe webhook', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.isPaymentsEnabled.mockReturnValue(true)
  })

  it('缺少签名返回 400', async () => {
    mocks.getStripeClient.mockResolvedValue({ webhooks: { constructEvent: vi.fn() } })
    const res = await webhookPost(postRequest('http://localhost/api/payments/stripe/webhook'))
    expect(res.status).toBe(400)
  })

  it('验签失败返回 400', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
    mocks.getStripeClient.mockResolvedValue({
      webhooks: { constructEvent: vi.fn().mockImplementation(() => { throw new Error('bad sig') }) },
    })
    const res = await webhookPost(postRequest('http://localhost/api/payments/stripe/webhook', { 'stripe-signature': 'sig' }))
    expect(res.status).toBe(400)
  })

  it('checkout.session.completed 激活套餐', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
    mocks.getStripeClient.mockResolvedValue({
      webhooks: {
        constructEvent: vi.fn().mockReturnValue({
          type: 'checkout.session.completed',
          data: { object: {
            client_reference_id: 'u1',
            customer: 'cus_1',
            subscription: 'sub_1',
            payment_intent: 'pi_1',
            amount_total: 9900,
            metadata: { planId: 'pro' },
          } },
        }),
      },
    })
    mocks.applySubscriptionStatus.mockResolvedValue({ planId: 'pro', active: true })
    mocks.recordStripePayment.mockResolvedValue(undefined)
    const res = await webhookPost(postRequest('http://localhost/api/payments/stripe/webhook', { 'stripe-signature': 'sig' }))
    expect(res.status).toBe(200)
    expect(mocks.applySubscriptionStatus).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1',
      planId: 'pro',
      status: 'active',
      stripeCustomerId: 'cus_1',
      stripeSubscriptionId: 'sub_1',
    }))
    expect(mocks.recordStripePayment).toHaveBeenCalledWith({
      userId: 'u1',
      planId: 'pro',
      tradeNo: 'sub_1',
      amount: 99,
      paymentIntentId: 'pi_1',
    })
  })

  it('订阅删除事件回退套餐', async () => {
    process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test'
    mocks.getStripeClient.mockResolvedValue({
      webhooks: {
        constructEvent: vi.fn().mockReturnValue({
          type: 'customer.subscription.deleted',
          data: { object: { id: 'sub_1', customer: 'cus_1', status: 'canceled', metadata: { userId: 'u1', planId: 'pro' } } },
        }),
      },
    })
    mocks.applySubscriptionStatus.mockResolvedValue({ planId: 'free', active: false })
    const res = await webhookPost(postRequest('http://localhost/api/payments/stripe/webhook', { 'stripe-signature': 'sig' }))
    expect(res.status).toBe(200)
    expect(mocks.applySubscriptionStatus).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1',
      status: 'canceled',
    }))
  })
})
