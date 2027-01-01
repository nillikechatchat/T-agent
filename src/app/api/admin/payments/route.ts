import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import {
  getStripeClient,
  listPaymentChannels,
  listPaymentRecords,
  updatePaymentRecordStatus,
  type PaymentRecordStatus,
} from '@/lib/payments'
import { readJsonBody } from '@/lib/json-body'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// GET /api/admin/payments — 支付流水（仅管理员）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const limit = Number(req.nextUrl.searchParams.get('limit') || 50)
  const filter = {
    userId: req.nextUrl.searchParams.get('userId') || undefined,
    status: req.nextUrl.searchParams.get('status') || undefined,
    provider: req.nextUrl.searchParams.get('provider') || undefined,
  }
  const payments = await listPaymentRecords(Number.isFinite(limit) ? limit : 50, filter)
  const total = payments.reduce((sum, record) => sum + (record.status === 'paid' ? record.amount : 0), 0)
  return NextResponse.json({
    payments,
    summary: { count: payments.length, totalAmount: Number(total.toFixed(2)) },
    channels: listPaymentChannels(),
  })
}

// PATCH /api/admin/payments — 人工对账：标记订单为已支付/已退款/已关闭
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const parsed = await readJsonBody<{ id?: string; status?: string; note?: string }>(req)
  if (!parsed.ok) return parsed.response
  const { id, status, note } = parsed.body
  const allowed: PaymentRecordStatus[] = ['paid', 'refunded', 'closed']
  if (!id || !status || !allowed.includes(status as PaymentRecordStatus)) {
    return NextResponse.json({ error: 'id 与 status（paid/refunded/closed）必填' }, { status: 400 })
  }
  const updated = await updatePaymentRecordStatus(id, status as PaymentRecordStatus, note)
  if (!updated) return NextResponse.json({ error: '支付流水不存在' }, { status: 404 })
  let stripeRefund: string | null = null
  if (status === 'refunded' && updated.provider === 'stripe' && updated.tradeNo.startsWith('sub_')) {
    const stripe = await getStripeClient()
    if (!stripe) {
      return NextResponse.json({ error: 'Stripe 渠道不可用，无法发起真实退款' }, { status: 503 })
    }
    try {
      const existing = await stripe.refunds.list({ charge: updated.tradeNo, limit: 1 })
      if (existing.data.length > 0) {
        stripeRefund = existing.data[0].id
      } else {
        const refund = await stripe.refunds.create({ charge: updated.tradeNo, reason: 'requested_by_customer' })
        stripeRefund = refund.id
      }
    } catch (error) {
      await updatePaymentRecordStatus(id, 'paid', note)
      return NextResponse.json(
        { error: `Stripe 退款失败，流水状态已恢复：${error instanceof Error ? error.message : '未知错误'}` },
        { status: 502 }
      )
    }
  }
  await recordAudit({
    action: 'payment.status_changed',
    userId: session.userId,
    resource: `payment:${updated.tradeNo}`,
    details: { targetUserId: updated.userId, tradeNo: updated.tradeNo, status, note: note || '', stripeRefund },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, payment: updated, stripeRefund })
}
