import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { billingSummaryToCsv, formatMonth, getBillingSummary } from '@/lib/billing'

export const dynamic = 'force-dynamic'

// GET /api/billing/export?month=YYYY-MM — 导出当月账单 CSV
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const month = req.nextUrl.searchParams.get('month') || formatMonth()
  const summary = await getBillingSummary(session.userId, month)
  if (!summary) {
    return NextResponse.json({ error: 'month 格式应为 YYYY-MM' }, { status: 400 })
  }
  const csv = billingSummaryToCsv(summary)
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="t-agent-billing-${month}.csv"`,
    },
  })
}
