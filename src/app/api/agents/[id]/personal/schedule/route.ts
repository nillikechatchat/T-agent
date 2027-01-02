import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { buildPersonalSchedule } from '@/lib/personal-schedule'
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
  const workStartHour = parseBoundedInt(search.get('workStartHour'), 9, 0, 23)
  const workEndHour = parseBoundedInt(search.get('workEndHour'), 18, 1, 24)
  const schedule = await buildPersonalSchedule(id, {
    days,
    focusMinutes,
    workStartHour,
    workEndHour,
  })
  return NextResponse.json(schedule)
}
