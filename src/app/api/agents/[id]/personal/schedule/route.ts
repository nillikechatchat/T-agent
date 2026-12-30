import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { buildPersonalSchedule } from '@/lib/personal-schedule'
import { requireSession } from '@/lib/session-guard'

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
  const days = Number(search.get('days') || 5)
  const focusMinutes = Number(search.get('focusMinutes') || 50)
  const workStartHour = Number(search.get('workStartHour') || 9)
  const workEndHour = Number(search.get('workEndHour') || 18)
  const schedule = await buildPersonalSchedule(id, {
    days: Number.isFinite(days) ? days : 5,
    focusMinutes: Number.isFinite(focusMinutes) ? focusMinutes : 50,
    workStartHour: Number.isFinite(workStartHour) ? workStartHour : 9,
    workEndHour: Number.isFinite(workEndHour) ? workEndHour : 18,
  })
  return NextResponse.json(schedule)
}
