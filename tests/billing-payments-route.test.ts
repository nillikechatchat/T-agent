import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listUserPaymentRecords: vi.fn(),
  paymentRecordsToCsv: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({
  listUserPaymentRecords: mocks.listUserPaymentRecords,
  paymentRecordsToCsv: mocks.paymentRecordsToCsv,
}))

import { GET } from '@/app/api/billing/payments/route'
import { GET as EXPORT } from '@/app/api/billing/payments/export/route'

describe('billing payments routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.listUserPaymentRecords.mockResolvedValue([
      { id: 'stripe:paid:1', provider: 'stripe', userId: 'u1', planId: 'pro', amount: 39, tradeNo: '1', status: 'paid', createdAt: '2026-12-30T00:00:00.000Z' },
      { id: 'alipay:paid:2', provider: 'alipay', userId: 'u1', planId: 'pro', amount: 49, tradeNo: '2', status: 'refunded', createdAt: '2026-12-29T00:00:00.000Z' },
    ])
    mocks.paymentRecordsToCsv.mockReturnValue('\uFEFFheader\nrow')
  })

  it('只返回当前用户订单并统计已支付金额', async () => {
    const res = await GET(new NextRequest('http://localhost/api/billing/payments?limit=10'))
    expect(res.status).toBe(200)
    expect(mocks.listUserPaymentRecords).toHaveBeenCalledWith('u1', 10)
    const data = await res.json()
    expect(data.payments).toHaveLength(2)
    expect(data.summary).toEqual({ count: 2, paidCount: 1, totalPaid: 39 })
  })

  it('导出当前用户 CSV', async () => {
    const res = await EXPORT(new NextRequest('http://localhost/api/billing/payments/export'))
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toContain('text/csv')
    expect(res.headers.get('Content-Disposition')).toContain('t-agent-payments-')
    expect(await res.text()).toContain('header')
  })
})
