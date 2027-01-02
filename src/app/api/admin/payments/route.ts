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
import { logger } from '@/lib/logger'
import {
  parseBoundedInt,
  parseIdFilter,
  parsePaymentStatusFilter,
  parseBoundedText,
} from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

function objectId(value: unknown): string | null {
  if (!value) return null
  if (typeof value === 'string') return value
  if (typeof value === 'object' && 'id' in value) {
    const id = (value as { id?: unknown }).id
    return typeof id === 'string' ? id : null
  }
  return null
}

async function resolveStripeRefundTarget(
  stripe: NonNullable<Awaited<ReturnType<typeof getStripeClient>>>,
  payment: {
    tradeNo: string
    stripePaymentIntentId?: string
    stripeChargeId?: string
  }
): Promise<{ charge?: string; paymentIntent?: string }> {
  if (payment.stripeChargeId) return { charge: payment.stripeChargeId }
  if (payment.stripePaymentIntentId) return { paymentIntent: payment.stripePaymentIntentId }
  if (!payment.tradeNo.startsWith('sub_')) return { charge: payment.tradeNo }

  const subscription = await stripe.subscriptions.retrieve(payment.tradeNo, {
    expand: ['latest_invoice.payment_intent.latest_charge'],
  })
  const invoice = subscription.latest_invoice
  const paymentIntent = invoice && typeof invoice === 'object' ? (invoice as { payment_intent?: unknown }).payment_intent : null
  const chargeId = paymentIntent && typeof paymentIntent === 'object'
    ? objectId((paymentIntent as { latest_charge?: unknown }).latest_charge)
    : null
  const paymentIntentId = objectId(paymentIntent)
  if (chargeId) return { charge: chargeId }
  if (paymentIntentId) return { paymentIntent: paymentIntentId }

  const invoices = await stripe.invoices.list({
    subscription: payment.tradeNo,
    status: 'paid',
    limit: 1,
    expand: ['data.payment_intent.latest_charge'],
  })
  const latest = invoices.data[0]
  const latestIntent = latest && typeof latest === 'object'
    ? (latest as { payment_intent?: unknown }).payment_intent
    : null
  const latestChargeId = latestIntent && typeof latestIntent === 'object'
    ? objectId((latestIntent as { latest_charge?: unknown }).latest_charge)
    : null
  const latestIntentId = objectId(latestIntent)
  if (latestChargeId) return { charge: latestChargeId }
  if (latestIntentId) return { paymentIntent: latestIntentId }
  throw new Error('无法定位该订阅对应的 Stripe 支付凭证')
}

// GET /api/admin/payments — 支付流水（仅管理员）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const limit = parseBoundedInt(req.nextUrl.searchParams.get('limit'), 50, 1, 200)
  const filter = {
    userId: parseIdFilter(req.nextUrl.searchParams.get('userId')),
    status: parsePaymentStatusFilter(req.nextUrl.searchParams.get('status')),
    provider: parseBoundedText(req.nextUrl.searchParams.get('provider'), 32),
  }
  const payments = await listPaymentRecords(limit, filter)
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
  if (status === 'refunded' && updated.provider === 'stripe') {
    const stripe = await getStripeClient()
    if (!stripe) {
      return NextResponse.json({ error: 'Stripe 渠道不可用，无法发起真实退款' }, { status: 503 })
    }
    try {
      const target = await resolveStripeRefundTarget(stripe, updated)
      const listParams = target.charge
        ? { charge: target.charge, limit: 1 }
        : { payment_intent: target.paymentIntent as string, limit: 1 }
      const existing = await stripe.refunds.list(listParams)
      if (existing.data.length > 0) {
        stripeRefund = existing.data[0].id
      } else {
        const refund = await stripe.refunds.create({
          ...(target.charge ? { charge: target.charge } : { payment_intent: target.paymentIntent as string }),
          reason: 'requested_by_customer',
        })
        stripeRefund = refund.id
      }
    } catch (error) {
      await updatePaymentRecordStatus(id, 'paid', note)
      logger.error('Stripe 退款失败', { paymentId: id, error: error instanceof Error ? error.message : String(error) })
      return NextResponse.json(
        { error: 'Stripe 退款失败，流水状态已恢复，请稍后重试' },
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
