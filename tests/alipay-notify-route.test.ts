import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  isAlipayEnabled: vi.fn(),
  verifyAlipaySign: vi.fn(),
  applyAlipayPayment: vi.fn(),
  userExists: vi.fn(),
}))

vi.mock('@/lib/payments', () => ({
  isAlipayEnabled: mocks.isAlipayEnabled,
  verifyAlipaySign: mocks.verifyAlipaySign,
  applyAlipayPayment: mocks.applyAlipayPayment,
}))
vi.mock('@/lib/billing-user', () => ({
  normalizeBillingUserId: (value: unknown) => typeof value === 'string' ? value.trim() : '',
  userExists: mocks.userExists,
}))

import { POST } from '@/app/api/payments/alipay/notify/route'

const ORIGINAL_ENV = { ...process.env }

function notify(body: Record<string, string>) {
  return new NextRequest('http://localhost/api/payments/alipay/notify', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  })
}

describe('alipay notify route security boundaries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.ALIPAY_PUBLIC_KEY = 'public-key'
    process.env.ALIPAY_APP_ID = 'app-1'
    mocks.isAlipayEnabled.mockReturnValue(true)
    mocks.verifyAlipaySign.mockReturnValue(true)
    mocks.userExists.mockResolvedValue(true)
    mocks.applyAlipayPayment.mockResolvedValue({ applied: true })
  })

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV }
  })

  it('returns 503 when alipay is disabled before reading body', async () => {
    mocks.isAlipayEnabled.mockReturnValue(false)
    const res = await POST(notify({ out_trade_no: 'order-1' }))
    expect(res.status).toBe(503)
    expect(mocks.verifyAlipaySign).not.toHaveBeenCalled()
  })

  it('rejects invalid signature before applying payment', async () => {
    mocks.verifyAlipaySign.mockReturnValue(false)
    const res = await POST(notify({
      out_trade_no: 'order-1',
      trade_no: 'trade-1',
      trade_status: 'TRADE_SUCCESS',
      passback_params: encodeURIComponent(JSON.stringify({ userId: 'user-1', planId: 'pro' })),
      total_amount: '99.00',
    }))
    expect(res.status).toBe(400)
    expect(mocks.applyAlipayPayment).not.toHaveBeenCalled()
  })

  it('rejects app_id mismatch', async () => {
    const res = await POST(notify({
      app_id: 'other-app',
      out_trade_no: 'order-1',
      trade_status: 'TRADE_SUCCESS',
    }))
    expect(res.status).toBe(400)
    expect(mocks.applyAlipayPayment).not.toHaveBeenCalled()
  })

  it('rejects invalid months and non-positive amount', async () => {
    const valid = {
      out_trade_no: 'order-1',
      trade_no: 'trade-1',
      trade_status: 'TRADE_SUCCESS',
      total_amount: '99.00',
    }
    const badMonths = await POST(notify({
      ...valid,
      passback_params: encodeURIComponent(JSON.stringify({ userId: 'user-1', planId: 'pro', months: 99 })),
    }))
    expect(badMonths.status).toBe(400)

    const badAmount = await POST(notify({
      ...valid,
      passback_params: encodeURIComponent(JSON.stringify({ userId: 'user-1', planId: 'pro' })),
      total_amount: '0',
    }))
    expect(badAmount.status).toBe(400)
    expect(mocks.applyAlipayPayment).not.toHaveBeenCalled()
  })

  it('applies valid successful payment', async () => {
    const res = await POST(notify({
      out_trade_no: 'order-1',
      trade_no: 'trade-1',
      trade_status: 'TRADE_SUCCESS',
      total_amount: '99.00',
      gmt_payment: '2027-01-02 12:00:00',
      passback_params: encodeURIComponent(JSON.stringify({ userId: 'user-1', planId: 'pro', months: 1 })),
    }))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('success')
    expect(mocks.applyAlipayPayment).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'user-1',
      planId: 'pro',
      tradeNo: 'trade-1',
      months: 1,
      amount: 99,
    }))
  })
})
