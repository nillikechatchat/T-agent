import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { listUserPaymentRecords } from '@/lib/payments'

export const dynamic = 'force-dynamic'

// GET /api/billing/payments — 当前用户自己的支付订单
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const rawLimit = Number(req.nextUrl.searchParams.get('limit') || 50)
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 50
  const payments = await listUserPaymentRecords(session.userId, limit)
  const paid = payments.filter((record) => record.status === 'paid')
  const totalPaid = paid.reduce((sum, record) => sum + Math.max(0, record.amount), 0)
  return NextResponse.json({
    payments,
    summary: {
      count: payments.length,
      paidCount: paid.length,
      totalPaid: Number(totalPaid.toFixed(2)),
    },
  })
}
