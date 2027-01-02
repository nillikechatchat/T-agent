import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCipheriv, randomBytes } from 'node:crypto'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  verifyWechatSignature: vi.fn(),
  applyWechatPayment: vi.fn(),
  userFindUnique: vi.fn(),
}))

vi.mock('@/lib/payments', () => ({
  verifyWechatSignature: mocks.verifyWechatSignature,
  applyWechatPayment: mocks.applyWechatPayment,
}))
vi.mock('@/lib/db', () => ({ db: { user: { findUnique: mocks.userFindUnique } } }))

import { POST } from '@/app/api/payments/wechat/notify/route'

const ORIGINAL_ENV = { ...process.env }
const API_V3_KEY = '0123456789abcdef0123456789abcdef'

function encryptResource(resource: unknown, associatedData = 'transaction') {
  const nonce = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(API_V3_KEY, 'utf8'), nonce)
  cipher.setAAD(Buffer.from(associatedData, 'utf8'))
  const body = Buffer.concat([cipher.update(JSON.stringify(resource), 'utf8'), cipher.final()])
  const ciphertext = Buffer.concat([body, cipher.getAuthTag()]).toString('base64')
  return {
    nonce: nonce.toString('base64'),
    associated_data: associatedData,
    ciphertext,
  }
}

describe('wechat notify route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.WECHAT_PAY_API_V3_KEY = API_V3_KEY
    mocks.verifyWechatSignature.mockReturnValue(true)
    mocks.userFindUnique.mockResolvedValue({ id: 'u1' })
    mocks.applyWechatPayment.mockResolvedValue({ planId: 'pro', applied: true })
  })

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV }
  })

  it('decrypts standard WeChat v3 nested resource and activates the plan', async () => {
    const encrypted = encryptResource({
      out_trade_no: 'order-1',
      transaction_id: 'tx-1',
      trade_state: 'SUCCESS',
      attach: JSON.stringify({ userId: 'user-1', planId: 'pro', months: 1 }),
      amount: { total: 9900 },
    })
    const req = new NextRequest('http://localhost/api/payments/wechat/notify', {
      method: 'POST',
      body: JSON.stringify({ resource: { ciphertext: encrypted } }),
    })
    const res = await POST(req)
    expect(res.status).toBe(200)
    expect(mocks.applyWechatPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-1',
        planId: 'pro',
        tradeNo: 'tx-1',
        amount: 99,
      }),
    )
  })

  it('rejects tampered associated_data', async () => {
    const encrypted = encryptResource({
      trade_state: 'SUCCESS',
      attach: JSON.stringify({ userId: 'user-1', planId: 'pro' }),
      transaction_id: 'tx-2',
    }, 'transaction')
    const req = new NextRequest('http://localhost/api/payments/wechat/notify', {
      method: 'POST',
      body: JSON.stringify({
        resource: { ciphertext: { ...encrypted, associated_data: 'wrong' } },
      }),
    })
    const res = await POST(req)
    expect(res.status).toBe(400)
    expect(mocks.applyWechatPayment).not.toHaveBeenCalled()
  })

  it('rejects invalid payment amount and months', async () => {
    const badAmount = new NextRequest('http://localhost/api/payments/wechat/notify', {
      method: 'POST',
      body: JSON.stringify({
        resource: {
          ciphertext: encryptResource({
            trade_state: 'SUCCESS',
            transaction_id: 'tx-3',
            attach: JSON.stringify({ userId: 'user-1', planId: 'pro' }),
            amount: { total: 0 },
          }),
        },
      }),
    })
    expect((await POST(badAmount)).status).toBe(400)

    const badMonths = new NextRequest('http://localhost/api/payments/wechat/notify', {
      method: 'POST',
      body: JSON.stringify({
        resource: {
          ciphertext: encryptResource({
            trade_state: 'SUCCESS',
            transaction_id: 'tx-4',
            attach: JSON.stringify({ userId: 'user-1', planId: 'pro', months: 999 }),
            amount: { total: 9900 },
          }),
        },
      }),
    })
    expect((await POST(badMonths)).status).toBe(400)
    expect(mocks.applyWechatPayment).not.toHaveBeenCalled()
  })
})
