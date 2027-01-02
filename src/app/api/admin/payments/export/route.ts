import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { listPaymentRecords, paymentRecordsToCsv } from '@/lib/payments'
import {
  parseBoundedText,
  parseIdFilter,
  parsePaymentStatusFilter,
} from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

// GET /api/admin/payments/export — 管理员导出支付流水 CSV（支持 userId/status/provider 筛选）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const filter = {
    userId: parseIdFilter(req.nextUrl.searchParams.get('userId')),
    status: parsePaymentStatusFilter(req.nextUrl.searchParams.get('status')),
    provider: parseBoundedText(req.nextUrl.searchParams.get('provider'), 32),
  }
  const payments = await listPaymentRecords(1000, filter)
  const csv = paymentRecordsToCsv(payments)
  const today = new Date().toISOString().slice(0, 10)
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="t-agent-admin-payments-${today}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
