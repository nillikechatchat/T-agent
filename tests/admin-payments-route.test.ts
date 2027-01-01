import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listPaymentRecords: vi.fn(),
  listPaymentChannels: vi.fn(),
  getStripeClient: vi.fn(),
  paymentRecordsToCsv: vi.fn(),
  updatePaymentRecordStatus: vi.fn(),
  readJsonBody: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({
  listPaymentRecords: mocks.listPaymentRecords,
  listPaymentChannels: mocks.listPaymentChannels,
  getStripeClient: mocks.getStripeClient,
  paymentRecordsToCsv: mocks.paymentRecordsToCsv,
  updatePaymentRecordStatus: mocks.updatePaymentRecordStatus,
}))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { GET, PATCH } from '@/app/api/admin/payments/route'
import { GET as EXPORT } from '@/app/api/admin/payments/export/route'

function patchRequest() {
  return new NextRequest('http://localhost/api/admin/payments', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('admin payments route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.listPaymentRecords.mockResolvedValue([
      { id: 'stripe:paid:1', provider: 'stripe', userId: 'u1', planId: 'pro', amount: 39, tradeNo: '1', status: 'paid', createdAt: '2026-12-30T00:00:00.000Z' },
      { id: 'alipay:paid:2', provider: 'alipay', userId: 'u2', planId: 'pro', amount: 49, tradeNo: '2', status: 'refunded', createdAt: '2026-12-29T00:00:00.000Z' },
    ])
    mocks.listPaymentChannels.mockReturnValue([
      { id: 'stripe', label: 'Stripe 订阅', enabled: true },
      { id: 'alipay', label: '支付宝当面付', enabled: false },
    ])
    mocks.getStripeClient.mockResolvedValue(null)
    mocks.updatePaymentRecordStatus.mockResolvedValue(null)
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: {} })
    mocks.recordAudit.mockResolvedValue(undefined)
    mocks.paymentRecordsToCsv.mockReturnValue('\uFEFFheader\nrow')
  })

  it('普通用户返回 403', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/admin/payments'))
    expect(res.status).toBe(403)
    expect(mocks.listPaymentRecords).not.toHaveBeenCalled()
  })

  it('管理员只统计已支付金额并透传 limit', async () => {
    const res = await GET(new NextRequest('http://localhost/api/admin/payments?limit=20'))
    expect(res.status).toBe(200)
    expect(mocks.listPaymentRecords).toHaveBeenCalledWith(20, { userId: undefined, status: undefined, provider: undefined })
    const data = await res.json()
    expect(data.summary).toEqual({ count: 2, totalAmount: 39 })
    expect(data.payments).toHaveLength(2)
    expect(data.channels).toEqual([
      { id: 'stripe', label: 'Stripe 订阅', enabled: true },
      { id: 'alipay', label: '支付宝当面付', enabled: false },
    ])
  })

  it('管理员按条件导出流水 CSV', async () => {
    const res = await EXPORT(new NextRequest('http://localhost/api/admin/payments/export?status=paid&provider=alipay&userId=u1'))
    expect(res.status).toBe(200)
    expect(mocks.listPaymentRecords).toHaveBeenCalledWith(1000, { userId: 'u1', status: 'paid', provider: 'alipay' })
    expect(res.headers.get('Content-Disposition')).toContain('t-agent-admin-payments-')
    expect(await res.text()).toContain('header')
  })

  it('PATCH 校验状态并写审计', async () => {
    mocks.getStripeClient.mockResolvedValue({
      refunds: {
        list: vi.fn().mockResolvedValue({ data: [{ id: 're_existing' }] }),
        create: vi.fn(),
      },
    })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { id: 'stripe:paid:1', status: 'refunded', note: '客服处理' } })
    mocks.updatePaymentRecordStatus.mockResolvedValue({
      id: 'stripe:paid:1', provider: 'stripe', userId: 'u1', planId: 'pro', amount: 39, tradeNo: '1', status: 'refunded', createdAt: '2026-12-30T00:00:00.000Z',
    })
    const res = await PATCH(patchRequest())
    expect(res.status).toBe(200)
    expect(mocks.updatePaymentRecordStatus).toHaveBeenCalledWith('stripe:paid:1', 'refunded', '客服处理')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({
      action: 'payment.status_changed',
      resource: 'payment:1',
    }))
  })

  it('PATCH 拒绝非法状态与不存在的流水', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { id: 'x', status: 'unknown' } })
    expect((await PATCH(patchRequest())).status).toBe(400)

    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { id: 'x', status: 'closed' } })
    expect((await PATCH(patchRequest())).status).toBe(404)
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })

  it('Stripe 订阅退款调用真实退款接口并幂等', async () => {
    const stripeRefundCreate = vi.fn().mockResolvedValue({ id: 're_1' })
    const stripeRefundList = vi.fn().mockResolvedValue({ data: [] })
    mocks.getStripeClient.mockResolvedValue({
      refunds: { create: stripeRefundCreate, list: stripeRefundList },
      subscriptions: {
        retrieve: vi.fn().mockResolvedValue({
          latest_invoice: { payment_intent: { id: 'pi_1', latest_charge: 'ch_1' } },
        }),
      },
    })
    mocks.updatePaymentRecordStatus.mockResolvedValue({
      id: 'stripe:paid:sub_1', provider: 'stripe', userId: 'u1', planId: 'pro', amount: 39, tradeNo: 'sub_1', status: 'refunded', createdAt: '2026-12-30T00:00:00.000Z',
    })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { id: 'stripe:paid:sub_1', status: 'refunded' } })
    const res = await PATCH(patchRequest())
    expect(res.status).toBe(200)
    expect(stripeRefundList).toHaveBeenCalledWith({ charge: 'ch_1', limit: 1 })
    expect(stripeRefundCreate).toHaveBeenCalledWith({ charge: 'ch_1', reason: 'requested_by_customer' })
    expect((await res.json()).stripeRefund).toBe('re_1')

    stripeRefundList.mockResolvedValue({ data: [{ id: 're_existing' }] })
    const again = await PATCH(patchRequest())
    expect((await again.json()).stripeRefund).toBe('re_existing')
    expect(stripeRefundCreate).toHaveBeenCalledTimes(1)
  })

  it('Stripe 退款失败时回滚本地流水状态', async () => {
    mocks.getStripeClient.mockResolvedValue({
      refunds: {
        create: vi.fn().mockRejectedValue(new Error('insufficient funds')),
        list: vi.fn().mockResolvedValue({ data: [] }),
      },
      subscriptions: {
        retrieve: vi.fn().mockResolvedValue({
          latest_invoice: { payment_intent: { id: 'pi_1', latest_charge: 'ch_1' } },
        }),
      },
    })
    mocks.updatePaymentRecordStatus.mockResolvedValue({
      id: 'stripe:paid:sub_1', provider: 'stripe', userId: 'u1', planId: 'pro', amount: 39, tradeNo: 'sub_1', status: 'refunded', createdAt: '2026-12-30T00:00:00.000Z',
    })
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { id: 'stripe:paid:sub_1', status: 'refunded' } })
    const res = await PATCH(patchRequest())
    expect(res.status).toBe(502)
    expect(mocks.updatePaymentRecordStatus).toHaveBeenLastCalledWith('stripe:paid:sub_1', 'paid', undefined)
    expect(mocks.recordAudit).not.toHaveBeenCalled()
  })
})
