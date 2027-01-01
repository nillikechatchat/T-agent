import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listPaymentRecords: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({ listPaymentRecords: mocks.listPaymentRecords }))

import { GET } from '@/app/api/admin/payments/route'

describe('admin payments route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.listPaymentRecords.mockResolvedValue([
      { id: 'stripe:paid:1', provider: 'stripe', userId: 'u1', planId: 'pro', amount: 39, tradeNo: '1', status: 'paid', createdAt: '2026-12-30T00:00:00.000Z' },
      { id: 'alipay:paid:2', provider: 'alipay', userId: 'u2', planId: 'pro', amount: 49, tradeNo: '2', status: 'refunded', createdAt: '2026-12-29T00:00:00.000Z' },
    ])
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
    expect(mocks.listPaymentRecords).toHaveBeenCalledWith(20)
    const data = await res.json()
    expect(data.summary).toEqual({ count: 2, totalAmount: 39 })
    expect(data.payments).toHaveLength(2)
  })
})
