import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBusinessMetrics } from '@/lib/business-metrics'
import { businessMetricsToCsv } from '@/lib/business-metrics-csv'

export const dynamic = 'force-dynamic'

// GET /api/admin/business-metrics/export?days=30 — 管理员导出经营指标 CSV
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const rawDays = Number(req.nextUrl.searchParams.get('days') || 30)
  const days = Number.isFinite(rawDays) ? Math.min(365, Math.max(1, Math.trunc(rawDays))) : 30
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
