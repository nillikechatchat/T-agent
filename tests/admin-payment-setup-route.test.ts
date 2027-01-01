import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getBillingPlans: vi.fn(),
  listPaymentChannels: vi.fn(),
  listInviteCodes: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/billing', () => ({ getBillingPlans: mocks.getBillingPlans }))
vi.mock('@/lib/payments', () => ({ listPaymentChannels: mocks.listPaymentChannels }))
vi.mock('@/lib/invites', () => ({ listInviteCodes: mocks.listInviteCodes }))

import { GET } from '@/app/api/admin/payment-setup/route'

const ORIGINAL_ENV = { ...process.env }

describe('admin payment setup route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.getBillingPlans.mockReturnValue([
      { id: 'pro', name: '专业版', stripePriceId: 'price_pro', priceCny: 99 },
    ])
    mocks.listPaymentChannels.mockReturnValue([
      { id: 'stripe', label: 'Stripe 订阅', enabled: false },
      { id: 'alipay', label: '支付宝当面付', enabled: false },
      { id: 'wechat', label: '微信支付 Native', enabled: false },
      { id: 'manual', label: '对公转账 / 人工开通', enabled: true },
    ])
    mocks.listInviteCodes.mockResolvedValue([])
    delete process.env.STRIPE_SECRET_KEY
    delete process.env.STRIPE_WEBHOOK_SECRET
    delete process.env.ALIPAY_APP_ID
    delete process.env.ALIPAY_PRIVATE_KEY
    delete process.env.ALIPAY_PUBLIC_KEY
    delete process.env.APP_URL
    delete process.env.ALIPAY_NOTIFY_URL
    delete process.env.WECHAT_PAY_NOTIFY_URL
    delete process.env.ALLOW_SELF_REGISTRATION
    delete process.env.REGISTRATION_REQUIRE_INVITE
  })

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV }
  })

  it('普通用户返回 403', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/admin/payment-setup'))
    expect(res.status).toBe(403)
  })

  it('输出缺失变量与上线检查清单且不泄露密钥', async () => {
    process.env.ALLOW_SELF_REGISTRATION = 'true'
    process.env.REGISTRATION_REQUIRE_INVITE = 'false'
    process.env.STRIPE_SECRET_KEY = 'sk_test_secret'
    const res = await GET(new NextRequest('http://localhost/api/admin/payment-setup'))
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.plansConfigured).toBe(true)
    expect(data.channels.find((c: { id: string }) => c.id === 'stripe').missing).toEqual(['STRIPE_WEBHOOK_SECRET'])
    expect(data.channels.find((c: { id: string }) => c.id === 'alipay').missing).toEqual([
      'ALIPAY_APP_ID',
      'ALIPAY_PRIVATE_KEY',
      'ALIPAY_PUBLIC_KEY',
    ])
    expect(JSON.stringify(data)).not.toContain('sk_test_secret')
    expect(data.checklist.find((item: { key: string }) => item.key === 'plans').done).toBe(true)
    expect(data.checklist.find((item: { key: string }) => item.key === 'channel').done).toBe(true)
    expect(data.salesReadiness).toMatchObject({
      canPublishPricing: true,
      canCollectOnline: false,
      canConvertVisitors: true,
    })
  })

  it('区分人工转账与在线收款、注册开关和试用配置', async () => {
    process.env.ALLOW_SELF_REGISTRATION = 'true'
    process.env.REGISTRATION_REQUIRE_INVITE = 'false'
    mocks.getBillingPlans.mockReturnValue([
      { id: 'pro', name: '专业版', stripePriceId: 'price_pro', priceCny: 99, trialDays: 7 },
    ])
    const res = await GET(new NextRequest('http://localhost/api/admin/payment-setup'))
    expect(res.status).toBe(200)
    const data = await res.json()
    expect(data.salesReadiness).toMatchObject({
      canPublishPricing: true,
      canCollectOnline: false,
      canConvertVisitors: true,
      canConvertToPaid: false,
    })
    expect(data.checklist.find((item: { key: string }) => item.key === 'trial').done).toBe(true)

    mocks.getBillingPlans.mockReturnValue([{ id: 'free', name: '免费版', priceCny: 0 }])
    const noPaid = await GET(new NextRequest('http://localhost/api/admin/payment-setup'))
    const noPaidData = await noPaid.json()
    expect(noPaidData.plansConfigured).toBe(false)
    expect(noPaidData.salesReadiness.canPublishPricing).toBe(false)
    expect(noPaidData.salesReadiness.canConvertVisitors).toBe(true)
    expect(noPaidData.salesReadiness.canConvertToPaid).toBe(false)
    expect(noPaidData.checklist.find((item: { key: string }) => item.key === 'plans').done).toBe(false)
  })

  it('要求邀请码时检查是否存在可用邀请码', async () => {
    mocks.listInviteCodes.mockResolvedValueOnce([])
    process.env.ALLOW_SELF_REGISTRATION = 'true'
    process.env.REGISTRATION_REQUIRE_INVITE = 'true'

    const blocked = await GET(new NextRequest('http://localhost/api/admin/payment-setup'))
    const blockedData = await blocked.json()
    expect(blockedData.salesReadiness.canConvertVisitors).toBe(false)
    expect(blockedData.checklist.find((item: { key: string }) => item.key === 'registration').done).toBe(false)

    mocks.listInviteCodes.mockResolvedValueOnce([{
      code: 'ABCDEF12',
      createdBy: 'admin',
      maxUses: 5,
      usedCount: 1,
      expiresAt: null,
      note: '',
      createdAt: new Date().toISOString(),
    }])
    const ready = await GET(new NextRequest('http://localhost/api/admin/payment-setup'))
    const readyData = await ready.json()
    expect(readyData.salesReadiness.canConvertVisitors).toBe(true)
    expect(readyData.salesReadiness.activeInvites).toBe(1)
  })
})
