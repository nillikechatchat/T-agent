import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getTraceAnalytics, getTraceDetail, ALLOWED_TRACE_FILTERS, validateTraceFilters } from '@/lib/observability-service'
import { parseBoundedInt } from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { searchParams } = new URL(req.url)
  const rejectedFilters = validateTraceFilters([...searchParams.keys()].filter((key) => !['mode', 'page', 'pageSize', 'traceId'].includes(key)))
  if (rejectedFilters.length) {
    return NextResponse.json({ error: '筛选字段不受支持或包含敏感字段', rejectedFilters, allowedFilters: ALLOWED_TRACE_FILTERS }, { status: 400 })
  }
  const mode = searchParams.get('mode') || 'list'

  const filter = {
    agentId: searchParams.get('agentId') || undefined,
    userId: session.role === 'admin' ? (searchParams.get('userId') || undefined) : session.userId,
    status: searchParams.get('status') as 'running' | 'completed' | 'failed' | 'cancelled' | 'timed_out' | undefined,
    startTime: searchParams.get('startTime') ? Number(searchParams.get('startTime')) : undefined,
    endTime: searchParams.get('endTime') ? Number(searchParams.get('endTime')) : undefined,
    page: parseBoundedInt(searchParams.get('page'), 1, 1, 10_000),
    pageSize: parseBoundedInt(searchParams.get('pageSize'), 20, 1, 100),
  }

  if (mode === 'detail') {
    const traceId = searchParams.get('traceId')
    if (!traceId) return NextResponse.json({ error: 'traceId 必填' }, { status: 400 })
    const detail = await getTraceDetail(traceId, session)
    return detail ? NextResponse.json(detail) : NextResponse.json({ error: '追踪记录不存在' }, { status: 404 })
  }

  const result = await getTraceAnalytics(filter, session)
  return NextResponse.json(mode === 'metrics' ? { metrics: result.metrics, queueHealth: result.queueHealth } : result)
}
