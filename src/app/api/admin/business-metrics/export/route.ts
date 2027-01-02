import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBusinessMetrics } from '@/lib/business-metrics'
import { businessMetricsToCsv } from '@/lib/business-metrics-csv'
import { parseBoundedInt } from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

// GET /api/admin/business-metrics/export?days=30 — 管理员导出经营指标 CSV
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const days = parseBoundedInt(req.nextUrl.searchParams.get('days'), 30, 1, 365)
  const metrics = await getBusinessMetrics({ windowDays: days })
  const csv = businessMetricsToCsv(metrics)
  const today = new Date().toISOString().slice(0, 10)
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="t-agent-business-metrics-${today}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
