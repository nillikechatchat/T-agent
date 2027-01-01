import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listUserPaymentRecords: vi.fn(),
  listPaymentRecords: vi.fn(),
}))

const RECORD = {
  id: 'stripe:paid:1',
  provider: 'stripe',
  userId: 'u1',
  planId: 'pro',
  amount: 39,
  tradeNo: 'sub_123',
  status: 'paid',
  createdAt: '2026-12-30T00:00:00.000Z',
}

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/payments', async () => {
  const actual = await vi.importActual<typeof import('@/lib/payments')>('@/lib/payments')
  return {
    ...actual,
    listUserPaymentRecords: mocks.listUserPaymentRecords,
    listPaymentRecords: mocks.listPaymentRecords,
  }
})

import { GET as USER_RECEIPT } from '@/app/api/billing/payments/[id]/receipt/route'
import { GET as ADMIN_RECEIPT } from '@/app/api/admin/payments/[id]/receipt/route'

function request(id: string) {
  return new NextRequest(`http://localhost/api/receipt/${id}`, { method: 'GET' })
}

describe('payment receipt routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.listUserPaymentRecords.mockResolvedValue([RECORD])
    mocks.listPaymentRecords.mockResolvedValue([RECORD])
  })

  it('用户只能下载自己的订单收据', async () => {
    const res = await USER_RECEIPT(request('stripe:paid:1'), {
      params: Promise.resolve({ id: 'stripe:paid:1' }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition')).toContain('t-agent-receipt-sub_123.csv')
    const csv = await res.text()
    expect(csv).toContain('receipt_no,sub_123')
    expect(csv).toContain('amount_cny,39.00')

    const missing = await USER_RECEIPT(request('other'), {
      params: Promise.resolve({ id: 'other' }),
    })
    expect(missing.status).toBe(404)
  })

  it('管理员可以下载任意订单收据，普通用户 403', async () => {
    expect(
      (await ADMIN_RECEIPT(request('stripe:paid:1'), {
        params: Promise.resolve({ id: 'stripe:paid:1' }),
      })).status
    ).toBe(403)

    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin', role: 'admin' })
    const res = await ADMIN_RECEIPT(request('sub_123'), {
      params: Promise.resolve({ id: 'sub_123' }),
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Disposition')).toContain('t-agent-admin-receipt-sub_123.csv')
    expect(await res.text()).toContain('receipt_no,sub_123')
  })
})
