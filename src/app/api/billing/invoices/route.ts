import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { listUserPaymentRecords } from '@/lib/payments'
import { createInvoiceRequest, listInvoiceRequests, type InvoiceTitleType } from '@/lib/invoices'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// GET /api/billing/invoices — 当前用户的发票申请记录
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const invoices = await listInvoiceRequests(100, { userId: session.userId })
  return NextResponse.json({ invoices })
}

// POST /api/billing/invoices — 基于已支付订单申请开票
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const parsed = await readJsonBody<{
    paymentId?: string
    titleType?: string
    title?: string
    taxNo?: string
    email?: string
  }>(req)
  if (!parsed.ok) return parsed.response
  const { paymentId, titleType, title, taxNo, email } = parsed.body

  if (!paymentId) return NextResponse.json({ error: '请选择要开票的支付订单' }, { status: 400 })
  if (typeof paymentId !== 'string') {
    return NextResponse.json({ error: '支付订单编号格式错误' }, { status: 400 })
  }
  if (taxNo !== undefined && typeof taxNo !== 'string') {
    return NextResponse.json({ error: '税号格式错误' }, { status: 400 })
  }
  if (titleType !== 'personal' && titleType !== 'company') {
    return NextResponse.json({ error: '发票抬头类型必须为 personal 或 company' }, { status: 400 })
  }
  if (!title || typeof title !== 'string' || !title.trim() || title.trim().length > 120) {
    return NextResponse.json({ error: '发票抬头必填且不超过 120 字' }, { status: 400 })
  }
  if (titleType === 'company' && (!taxNo || typeof taxNo !== 'string' || !taxNo.trim() || taxNo.trim().length < 6 || taxNo.trim().length > 30)) {
    return NextResponse.json({ error: '企业抬头需填写 6-30 位税号' }, { status: 400 })
  }
  if (!email || typeof email !== 'string' || !email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
    return NextResponse.json({ error: '请填写有效的接收邮箱' }, { status: 400 })
  }

  const payments = await listUserPaymentRecords(session.userId, 500)
  const payment = payments.find((item) => item.id === paymentId || item.tradeNo === paymentId)
  if (!payment) return NextResponse.json({ error: '支付订单不存在或无权访问' }, { status: 404 })
  if (payment.status !== 'paid') {
    return NextResponse.json({ error: '仅已支付订单可以申请开票' }, { status: 400 })
  }

  const result = await createInvoiceRequest({
    userId: session.userId,
    paymentId: payment.id,
    tradeNo: payment.tradeNo,
    provider: payment.provider,
    planId: payment.planId,
    amount: payment.amount,
    titleType: titleType as InvoiceTitleType,
    title: title.trim(),
    taxNo: taxNo?.trim(),
    email: email.trim(),
  })
  if (!result.ok) {
    return NextResponse.json({ error: '该订单已存在开票申请', invoice: result.existing }, { status: 409 })
  }
  await recordAudit({
    action: 'invoice.requested',
    userId: session.userId,
    resource: `invoice:${result.invoice.id}`,
    details: {
      paymentId: payment.id,
      tradeNo: payment.tradeNo,
      amount: payment.amount,
      titleType,
    },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, invoice: result.invoice }, { status: 201 })
}
