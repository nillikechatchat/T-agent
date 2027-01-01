import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { listUserPaymentRecords, paymentRecordsToCsv } from '@/lib/payments'

export const dynamic = 'force-dynamic'

// GET /api/billing/payments/export — 导出当前用户支付订单 CSV
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const payments = await listUserPaymentRecords(session.userId, 500)
  const csv = paymentRecordsToCsv(payments)
  const today = new Date().toISOString().slice(0, 10)
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="t-agent-payments-${today}.csv"`,
    },
  })
}
