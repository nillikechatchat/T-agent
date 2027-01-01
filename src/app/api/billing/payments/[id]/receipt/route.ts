import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { listUserPaymentRecords, paymentReceiptToCsv } from '@/lib/payments'

export const dynamic = 'force-dynamic'

// GET /api/billing/payments/[id]/receipt — 下载当前用户指定订单的收据 CSV
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await context.params
  const records = await listUserPaymentRecords(session.userId, 500)
  const record = records.find((item) => item.id === id || item.tradeNo === id)
  if (!record) {
    return NextResponse.json({ error: '订单不存在或无权访问' }, { status: 404 })
  }

  const csv = paymentReceiptToCsv(record)
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="t-agent-receipt-${record.tradeNo.replace(/[^a-zA-Z0-9_-]/g, '')}.csv"`,
    },
  })
}
