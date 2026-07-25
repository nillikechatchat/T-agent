import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { queryTraces, getAggregatedMetrics } from '@/lib/observability'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { searchParams } = new URL(req.url)
  const mode = searchParams.get('mode') || 'list'

  const filter = {
    agentId: searchParams.get('agentId') || undefined,
    userId: session.role === 'admin' ? (searchParams.get('userId') || undefined) : session.userId,
    status: searchParams.get('status') as 'running' | 'completed' | 'failed' | undefined,
    startTime: searchParams.get('startTime') ? Number(searchParams.get('startTime')) : undefined,
    endTime: searchParams.get('endTime') ? Number(searchParams.get('endTime')) : undefined,
    page: Number(searchParams.get('page')) || 1,
    pageSize: Number(searchParams.get('pageSize')) || 20,
  }

  if (mode === 'metrics') {
    const metrics = await getAggregatedMetrics(filter)
    return NextResponse.json({ metrics })
  }

  const result = await queryTraces(filter)
  return NextResponse.json(result)
}
