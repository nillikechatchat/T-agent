import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  listUserPaymentRecords: vi.fn(),
  listInvoiceRequests: vi.fn(),
  createInvoiceRequest: vi.fn(),
  updateInvoiceRequestStatus: vi.fn(),
  recordAudit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/payments', () => ({ listUserPaymentRecords: mocks.listUserPaymentRecords }))
vi.mock('@/lib/invoices', () => ({
  listInvoiceRequests: mocks.listInvoiceRequests,
  createInvoiceRequest: mocks.createInvoiceRequest,
  updateInvoiceRequestStatus: mocks.updateInvoiceRequestStatus,
}))
vi.mock('@/lib/protocol-stack/audit-log', () => ({ recordAudit: mocks.recordAudit }))
vi.mock('@/lib/client-ip', () => ({ resolveClientIp: () => '127.0.0.1' }))

import { GET as USER_GET, POST as USER_POST } from '@/app/api/billing/invoices/route'
import { GET as ADMIN_GET, PATCH as ADMIN_PATCH } from '@/app/api/admin/invoices/route'

const PAYMENT = {
  id: 'stripe:paid:sub_1',
  provider: 'stripe',
  userId: 'u1',
  planId: 'pro',
  amount: 99,
  tradeNo: 'sub_1',
  status: 'paid',
  createdAt: '2026-12-30T00:00:00.000Z',
}

const INVOICE = {
  id: 'inv-1',
  userId: 'u1',
  paymentId: PAYMENT.id,
  tradeNo: PAYMENT.tradeNo,
  provider: 'stripe',
  planId: 'pro',
  amount: 99,
  titleType: 'company',
  title: '示例科技',
  taxNo: '91310000MA1K000001',
  email: 'finance@example.com',
  status: 'pending',
  createdAt: '2026-12-30T00:00:00.000Z',
  updatedAt: '2026-12-30T00:00:00.000Z',
}

function request(url: string, method = 'GET') {
  return new NextRequest(url, { method, headers: { 'Content-Type': 'application/json' } })
}

describe('invoice routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.listUserPaymentRecords.mockResolvedValue([PAYMENT])
    mocks.listInvoiceRequests.mockResolvedValue([INVOICE])
    mocks.createInvoiceRequest.mockResolvedValue({ ok: true, invoice: INVOICE })
    mocks.updateInvoiceRequestStatus.mockResolvedValue({ ...INVOICE, status: 'issued', issuedAt: '2026-12-31T00:00:00.000Z' })
    mocks.recordAudit.mockResolvedValue(undefined)
  })

  it('用户查询自己的发票申请', async () => {
    const res = await USER_GET(request('http://localhost/api/billing/invoices'))
    expect(res.status).toBe(200)
    expect(mocks.listInvoiceRequests).toHaveBeenCalledWith(100, { userId: 'u1' })
    expect((await res.json()).invoices).toHaveLength(1)
  })

  it('用户基于已支付订单申请开票且金额取自订单', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: {
        paymentId: PAYMENT.id,
        titleType: 'company',
        title: '示例科技',
        taxNo: '91310000MA1K000001',
        email: 'finance@example.com',
      },
    })
    const res = await USER_POST(request('http://localhost/api/billing/invoices', 'POST'))
    expect(res.status).toBe(201)
    expect(mocks.createInvoiceRequest).toHaveBeenCalledWith(expect.objectContaining({
      userId: 'u1',
      paymentId: PAYMENT.id,
      amount: 99,
      titleType: 'company',
    }))
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'invoice.requested' }))
  })

  it('未支付订单不能申请开票，重复申请返回 409', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { paymentId: PAYMENT.id, titleType: 'personal', title: '张三', email: 'a@b.com' },
    })
    mocks.listUserPaymentRecords.mockResolvedValue([{ ...PAYMENT, status: 'refunded' }])
    expect((await USER_POST(request('http://localhost/api/billing/invoices', 'POST'))).status).toBe(400)

    mocks.listUserPaymentRecords.mockResolvedValue([PAYMENT])
    mocks.createInvoiceRequest.mockResolvedValue({ ok: false, reason: 'duplicate', existing: INVOICE })
    expect((await USER_POST(request('http://localhost/api/billing/invoices', 'POST'))).status).toBe(409)
  })

  it('管理员查询并更新开票状态', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    const list = await ADMIN_GET(request('http://localhost/api/admin/invoices?status=pending'))
    expect(list.status).toBe(200)
    expect(mocks.listInvoiceRequests).toHaveBeenCalledWith(500, { status: 'pending', userId: undefined })
    expect((await list.json()).summary.pending).toBe(1)

    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { id: 'inv-1', status: 'issued', note: '已开具' } })
    const patch = await ADMIN_PATCH(request('http://localhost/api/admin/invoices', 'PATCH'))
    expect(patch.status).toBe(200)
    expect(mocks.updateInvoiceRequestStatus).toHaveBeenCalledWith('inv-1', 'issued', '已开具')
    expect(mocks.recordAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'invoice.status_changed' }))
  })

  it('普通用户访问管理员接口返回 403', async () => {
    expect((await ADMIN_GET(request('http://localhost/api/admin/invoices'))).status).toBe(403)
  })

  it('拒绝非字符串抬头、税号或邮箱', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { paymentId: PAYMENT.id, titleType: 'company', title: 123, taxNo: 456, email: 789 },
    })
    expect((await USER_POST(request('http://localhost/api/billing/invoices', 'POST'))).status).toBe(400)
    expect(mocks.createInvoiceRequest).not.toHaveBeenCalled()
  })

  it('拒绝非字符串订单编号与管理员备注', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { paymentId: 42, titleType: 'personal', title: '张三', email: 'a@b.com' },
    })
    expect((await USER_POST(request('http://localhost/api/billing/invoices', 'POST'))).status).toBe(400)

    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { id: 'inv-1', status: 'issued', note: 123 } })
    expect((await ADMIN_PATCH(request('http://localhost/api/admin/invoices', 'PATCH'))).status).toBe(400)
    expect(mocks.updateInvoiceRequestStatus).not.toHaveBeenCalled()
  })
})
