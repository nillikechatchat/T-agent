import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { evaluateSloAlerts, getSloMetrics } from '@/lib/observability-service'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const metrics = await getSloMetrics(session.userId, session.role === 'admin')
  if (session.role === 'admin') await evaluateSloAlerts()
  return NextResponse.json({ windows: metrics })
}
