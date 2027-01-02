import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import {
  DEFAULT_SNOOZE_HOURS,
  MAX_SNOOZE_HOURS,
  snoozePersonalAction,
} from '@/lib/personal-action-states'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const key = typeof body.key === 'string' ? body.key.trim() : ''
  if (!key || key.length > 200) {
    return NextResponse.json({ error: 'key 必填且不超过 200 字符' }, { status: 400 })
  }
  const rawHours = typeof body.hours === 'number' && Number.isFinite(body.hours)
    ? Math.floor(body.hours)
    : DEFAULT_SNOOZE_HOURS
  const hours = Math.min(MAX_SNOOZE_HOURS, Math.max(1, rawHours))
  const agent = await db.agent.findUnique({
    where: { id },
    select: { createdBy: true },
  })
  if (!agent?.createdBy) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const result = await snoozePersonalAction(agent.createdBy, id, key, hours)
  if (!result) {
    return NextResponse.json({ error: '无法延后该建议' }, { status: 400 })
  }
  return NextResponse.json({ ...result, hours })
}
