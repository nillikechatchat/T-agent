import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  isWechatPayEnabled: vi.fn(),
  resolveWechatAmount: vi.fn(),
  signWechatRequest: vi.fn(),
  createPaymentOrder: vi.fn(),
  fetch: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))
vi.mock('@/lib/payments', () => ({
  isWechatPayEnabled: mocks.isWechatPayEnabled,
  resolveWechatAmount: mocks.resolveWechatAmount,
  signWechatRequest: mocks.signWechatRequest,
  createPaymentOrder: mocks.createPaymentOrder,
}))

import { POST } from '@/app/api/payments/wechat/checkout/route'

describe('WeChat Native checkout', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('fetch', mocks.fetch)
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { planId: 'pro' } })
    mocks.isWechatPayEnabled.mockReturnValue(true)
    mocks.resolveWechatAmount.mockReturnValue(99)
    mocks.signWechatRequest.mockReturnValue('signature')
    mocks.createPaymentOrder.mockResolvedValue({})
    process.env.BILLING_PLANS = JSON.stringify([{ id: 'pro', name: '专业版', priceCny: 99 }])
    process.env.WECHAT_PAY_NOTIFY_URL = 'https://shop.example.com/api/payments/wechat/notify'
    mocks.fetch.mockResolvedValue({ json: async () => ({ code_url: 'weixin://pay/x' }) })
  })

  it('禁用渠道返回 400', async () => {
    process.env.BILLING_PLANS = JSON.stringify([{ id: 'pro', name: '专业版', priceCny: 99, wechatPurchasable: false }])
    const res = await POST(new NextRequest('http://localhost/api/payments/wechat/checkout', { method: 'POST' }))
    expect(res.status).toBe(400)
    expect(mocks.fetch).not.toHaveBeenCalled()
  })

  it('使用微信网关 Host 并将回调地址放在 notify_url', async () => {
    const res = await POST(new NextRequest('http://localhost/api/payments/wechat/checkout', { method: 'POST' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ codeUrl: 'weixin://pay/x', amount: 99 })
    const [url, init] = mocks.fetch.mock.calls[0]
    expect(url).toBe('https://api.mch.weixin.qq.com/v3/pay/transactions/native')
    expect((init.headers as Record<string, string>).Host).toBeUndefined()
    const body = JSON.parse(init.body as string)
    expect(body.notify_url).toBe('https://shop.example.com/api/payments/wechat/notify')
    expect(body.amount.total).toBe(9900)
    expect(mocks.createPaymentOrder).toHaveBeenCalledWith(expect.objectContaining({
      provider: 'wechat',
      userId: 'u1',
      planId: 'pro',
      amount: 99,
      months: 1,
    }))
  })

  it('上游异常不回显内部错误详情', async () => {
    mocks.fetch.mockRejectedValue(new Error('PRIVATE_KEY_SECRET leaked: sk_test_123'))
    const res = await POST(new NextRequest('http://localhost/api/payments/wechat/checkout', { method: 'POST' }))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('创建微信订单失败，请稍后重试')
    expect(JSON.stringify(body)).not.toContain('sk_test_123')
    expect(mocks.loggerError).toHaveBeenCalled()
  })
})
