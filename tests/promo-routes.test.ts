import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  recordAudit: vi.fn(),
  listPromoCodes: vi.fn(),
  createPromoCode: vi.fn(),
  setPromoCodeDisabled: vi.fn(),
  listUserPromoRedemptions: vi.fn(),
  calculatePromoDiscount: vi.fn(),
  validatePromoCode: vi.fn(),
  redeemPromoCode: vi.fn(),
  getPromoCode: vi.fn(),
  isPromoUsable: vi.fn(),
  isStripeNativePromo: vi.fn(),
  getStripeClient: vi.fn(),
  isPaymentsEnabled: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))
vi.mock('@/lib/promo-codes', () => ({
  listPromoCodes: mocks.listPromoCodes,
  createPromoCode: mocks.createPromoCode,
  setPromoCodeDisabled: mocks.setPromoCodeDisabled,
  listUserPromoRedemptions: mocks.listUserPromoRedemptions,
  calculatePromoDiscount: mocks.calculatePromoDiscount,
  validatePromoCode: mocks.validatePromoCode,
  redeemPromoCode: mocks.redeemPromoCode,
  getPromoCode: mocks.getPromoCode,
  isPromoUsable: mocks.isPromoUsable,
  isStripeNativePromo: mocks.isStripeNativePromo,
}))
vi.mock('@/lib/payments', () => ({
  getStripeClient: mocks.getStripeClient,
  isPaymentsEnabled: mocks.isPaymentsEnabled,
}))

import { GET as adminPromoGet, POST as adminPromoPost, PATCH as adminPromoPatch } from '@/app/api/admin/promos/route'
import { GET as billingPromoGet, POST as billingPromoPost } from '@/app/api/billing/promo/route'
import { POST as stripeCheckoutPost } from '@/app/api/payments/stripe/checkout/route'

function request(method: string, url = 'http://localhost/api/billing/promo') {
  return new NextRequest(url, { method, headers: { 'Content-Type': 'application/json' } })
}

const promo = {
  code: 'LAUNCH20',
  createdBy: 'admin-1',
  type: 'percent' as const,
  value: 20,
  maxUses: 5,
  usedCount: 0,
  expiresAt: null,
  note: '',
  createdAt: '2027-01-01T00:00:00.000Z',
}

describe('admin promos route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: {} })
    mocks.recordAudit.mockResolvedValue(undefined)
    mocks.listPromoCodes.mockResolvedValue([
      promo,
      { ...promo, code: 'OLD10', disabled: true },
    ])
    mocks.createPromoCode.mockResolvedValue(promo)
    mocks.setPromoCodeDisabled.mockResolvedValue({ ...promo, disabled: true })
  })

  it('blocks non-admin users', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    expect((await adminPromoGet(request('GET'))).status).toBe(403)
    expect((await adminPromoPost(request('POST'))).status).toBe(403)
    expect((await adminPromoPatch(request('PATCH'))).status).toBe(403)
  })

  it('returns promo codes and summary', async () => {
    const res = await adminPromoGet(request('GET'))
    expect(res.status).toBe(200)
    expect((await res.json()).summary).toEqual({ total: 2, active: 1, used: 0, disabled: 1 })
  })

  it('creates promo with validation and audit', async () => {
    process.env.BILLING_PLANS = JSON.stringify([{ id: 'pro', name: '专业版' }])
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { type: 'percent', value: 20, planId: 'pro', maxUses: 5, expiresInDays: 7 },
    })
    const res = await adminPromoPost(request('POST'))
    expect(res.status).toBe(201)
    expect(mocks.createPromoCode).toHaveBeenCalledWith(expect.objectContaining({
      createdBy: 'admin-1',
      type: 'percent',
      value: 20,
      planId: 'pro',
      maxUses: 5,
    }))
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.promo_created',
      resource: 'promo:LAUNCH20',
    }))
  })

  it('rejects invalid type, value, plan, and expiry', async () => {
    process.env.BILLING_PLANS = JSON.stringify([{ id: 'pro', name: '专业版' }])
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'free', value: 20 } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 120 } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 10, planId: 'ghost' } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 10, expiresInDays: -1 } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 10, code: 123 } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 10, note: { bad: true } } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 10, maxUses: '5' } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 10, maxUses: 0 } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { type: 'percent', value: 10, expiresInDays: 99999 } })
    expect((await adminPromoPost(request('POST'))).status).toBe(400)
    expect(mocks.createPromoCode).not.toHaveBeenCalled()
  })

  it('toggles disabled state with audit', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { code: 'LAUNCH20', disabled: true } })
    const res = await adminPromoPatch(request('PATCH'))
    expect(res.status).toBe(200)
    expect(mocks.setPromoCodeDisabled).toHaveBeenCalledWith('LAUNCH20', true)
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.promo_updated',
    }))
  })
})

describe('billing promo route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: {} })
    mocks.recordAudit.mockResolvedValue(undefined)
    process.env.BILLING_PLANS = JSON.stringify([{ id: 'pro', name: '专业版', priceCny: 99 }])
  })

  it('returns current user redemptions', async () => {
    mocks.listUserPromoRedemptions.mockResolvedValue([
      { code: 'LAUNCH20', userId: 'u1', redeemedAt: '2027-01-01T00:00:00.000Z' },
    ])
    const res = await billingPromoGet(request('GET'))
    expect(res.status).toBe(200)
    expect((await res.json()).redemptions).toHaveLength(1)
    expect(mocks.listUserPromoRedemptions).toHaveBeenCalledWith('u1')
  })

  it('validates a promo and previews the discount without redeeming', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { code: 'launch20', planId: 'pro' } })
    mocks.validatePromoCode.mockResolvedValue({ ok: true, record: promo })
    mocks.calculatePromoDiscount.mockReturnValue({ discountCny: 19.8, finalCny: 79.2, stripePercentOff: 20 })
    const res = await billingPromoPost(request('POST'))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      ok: true,
      discount: { discountCny: 19.8, finalCny: 79.2, stripePercentOff: 20 },
    })
    expect(mocks.redeemPromoCode).not.toHaveBeenCalled()
  })

  it('redeems a promo and records audit', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { code: 'launch20', redeem: true } })
    mocks.redeemPromoCode.mockResolvedValue({
      ok: true,
      record: { ...promo, usedCount: 1 },
      redemption: { code: 'LAUNCH20', userId: 'u1', redeemedAt: '2027-01-01T00:00:00.000Z' },
    })
    const res = await billingPromoPost(request('POST'))
    expect(res.status).toBe(200)
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'billing.promo_redeemed',
      userId: 'u1',
      resource: 'promo:LAUNCH20',
    }))
  })

  it('returns 400 when promo is invalid', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { code: 'EXPIRED' } })
    mocks.validatePromoCode.mockResolvedValue({ ok: false, reason: '优惠码已过期' })
    const res = await billingPromoPost(request('POST'))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: '优惠码已过期' })
  })
})

describe('Stripe checkout promo discount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { planId: 'pro', promoCode: 'launch20' } })
    mocks.isPaymentsEnabled.mockReturnValue(true)
    process.env.BILLING_PLANS = JSON.stringify([{
      id: 'pro', name: '专业版', stripePriceId: 'price_pro', priceCny: 99,
    }])
  })

  it('creates a one-time coupon and attaches it to checkout', async () => {
    const couponsCreate = vi.fn().mockResolvedValue({ id: 'coupon_1' })
    const sessionsCreate = vi.fn().mockResolvedValue({ url: 'https://checkout.stripe.com/p', id: 'cs_1' })
    mocks.getStripeClient.mockResolvedValue({
      coupons: { create: couponsCreate },
      checkout: { sessions: { create: sessionsCreate } },
    })
    mocks.getPromoCode.mockResolvedValue(promo)
    mocks.isPromoUsable.mockReturnValue({ ok: true })
    mocks.isStripeNativePromo.mockReturnValue(true)

    const res = await stripeCheckoutPost(request('POST', 'http://localhost/api/payments/stripe/checkout'))
    expect(res.status).toBe(200)
    expect(couponsCreate).toHaveBeenCalledWith(expect.objectContaining({
      percent_off: 20,
      duration: 'once',
    }))
    expect(sessionsCreate).toHaveBeenCalledWith(expect.objectContaining({
      discounts: [{ coupon: 'coupon_1' }],
    }))
  })

  it('rejects unusable promo codes and applies fixed amount coupons', async () => {
    mocks.getStripeClient.mockResolvedValue({
      coupons: { create: vi.fn() },
      checkout: { sessions: { create: vi.fn() } },
    })
    mocks.getPromoCode.mockResolvedValue(promo)
    mocks.isPromoUsable.mockReturnValue({ ok: false, reason: '优惠码已过期' })
    const expired = await stripeCheckoutPost(request('POST', 'http://localhost/api/payments/stripe/checkout'))
    expect(expired.status).toBe(400)
    expect(await expired.json()).toEqual({ error: '优惠码已过期' })

    mocks.isPromoUsable.mockReturnValue({ ok: true })
    mocks.isStripeNativePromo.mockReturnValue(true)
    mocks.getPromoCode.mockResolvedValue({ ...promo, type: 'fixed', value: 30 })
    const couponsCreate = vi.fn().mockResolvedValue({ id: 'coupon_fixed' })
    const sessionsCreate = vi.fn().mockResolvedValue({ url: 'https://checkout.stripe.com/f', id: 'cs_f' })
    mocks.getStripeClient.mockResolvedValue({
      coupons: { create: couponsCreate },
      checkout: { sessions: { create: sessionsCreate } },
    })
    const fixed = await stripeCheckoutPost(request('POST', 'http://localhost/api/payments/stripe/checkout'))
    expect(fixed.status).toBe(200)
    expect(couponsCreate).toHaveBeenCalledWith(expect.objectContaining({
      amount_off: 3000,
      currency: 'cny',
      duration: 'once',
    }))
    expect(sessionsCreate).toHaveBeenCalledWith(expect.objectContaining({
      discounts: [{ coupon: 'coupon_fixed' }],
    }))
  })
})
