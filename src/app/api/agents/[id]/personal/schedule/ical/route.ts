import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { buildPersonalSchedule, buildScheduleIcal } from '@/lib/personal-schedule'
import { requireSession } from '@/lib/session-guard'
import { parseBoundedInt } from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const search = req.nextUrl.searchParams
  const days = parseBoundedInt(search.get('days'), 5, 1, 30)
  const focusMinutes = parseBoundedInt(search.get('focusMinutes'), 50, 10, 240)
  const plan = await buildPersonalSchedule(id, {
    days,
    focusMinutes,
  })
  const ics = buildScheduleIcal(plan)
  return new NextResponse(ics, {
    status: 200,
    headers: {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Content-Disposition': 'attachment; filename="tagent-schedule.ics"',
      'Cache-Control': 'no-store',
    },
  })
}
