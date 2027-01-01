import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getPaymentOrderForUser: vi.fn(),
  resolvePaymentOrderStatus: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', () => ({
  getPaymentOrderForUser: mocks.getPaymentOrderForUser,
  resolvePaymentOrderStatus: mocks.resolvePaymentOrderStatus,
}))

import { GET } from '@/app/api/billing/payments/status/route'

const order = {
  id: 'payment-order:TG1',
  outTradeNo: 'TG1',
  provider: 'alipay' as const,
  userId: 'u1',
  planId: 'pro',
  amount: 39,
  months: 1,
  status: 'pending' as const,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
  expiresAt: '2027-01-01T00:30:00.000Z',
}

describe('payment order status route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getPaymentOrderForUser.mockResolvedValue(order)
    mocks.resolvePaymentOrderStatus.mockReturnValue('pending')
  })

  it('requires a valid order number', async () => {
    const res = await GET(new NextRequest('http://localhost/api/billing/payments/status'))
    expect(res.status).toBe(400)
  })

  it('does not expose another user order', async () => {
    mocks.getPaymentOrderForUser.mockResolvedValue(null)
    const res = await GET(new NextRequest('http://localhost/api/billing/payments/status?outTradeNo=TG1'))
    expect(res.status).toBe(404)
    expect(mocks.getPaymentOrderForUser).toHaveBeenCalledWith('TG1', 'u1')
  })

  it('returns the current order status for polling', async () => {
    mocks.resolvePaymentOrderStatus.mockReturnValue('paid')
    const res = await GET(new NextRequest('http://localhost/api/billing/payments/status?outTradeNo=TG1'))
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.order).toMatchObject({
      outTradeNo: 'TG1',
      status: 'paid',
      provider: 'alipay',
      planId: 'pro',
      amount: 39,
    })
    expect(body.order.userId).toBeUndefined()
  })
})
