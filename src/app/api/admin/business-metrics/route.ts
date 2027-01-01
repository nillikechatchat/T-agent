import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBusinessMetrics } from '@/lib/business-metrics'

export const dynamic = 'force-dynamic'

// GET /api/admin/business-metrics?days=30 — 经营指标（仅管理员）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const rawDays = Number(req.nextUrl.searchParams.get('days') || 30)
  const days = Number.isFinite(rawDays) ? Math.min(365, Math.max(1, Math.trunc(rawDays))) : 30
  const metrics = await getBusinessMetrics({ windowDays: days })
  return NextResponse.json({ metrics })
}
