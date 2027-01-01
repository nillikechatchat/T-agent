import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { listPaymentRecords, paymentReceiptToCsv } from '@/lib/payments'

export const dynamic = 'force-dynamic'

// GET /api/admin/payments/[id]/receipt — 管理员下载任意订单的对账收据 CSV
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  const { id } = await context.params
  const records = await listPaymentRecords(1000)
  const record = records.find((item) => item.id === id || item.tradeNo === id)
  if (!record) {
    return NextResponse.json({ error: '支付流水不存在' }, { status: 404 })
  }

  const csv = paymentReceiptToCsv(record)
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="t-agent-admin-receipt-${record.tradeNo.replace(/[^a-zA-Z0-9_-]/g, '')}.csv"`,
    },
  })
}
