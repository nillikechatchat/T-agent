import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { acceptScheduleBlock } from '@/lib/personal-schedule'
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
  const goalId = typeof body.goalId === 'string' ? body.goalId.trim() : ''
  const stepId = typeof body.stepId === 'string' ? body.stepId.trim() : ''
  const startAt = typeof body.startAt === 'string' ? body.startAt.trim() : ''
  const endAt = typeof body.endAt === 'string' ? body.endAt.trim() : ''
  if (!goalId || !stepId || !startAt || !endAt) {
    return NextResponse.json({ error: 'goalId、stepId、startAt、endAt 必填' }, { status: 400 })
  }
  const result = await acceptScheduleBlock(id, { goalId, stepId, startAt, endAt })
  if (!result.ok) {
    if (result.reason === 'invalid' || result.reason === 'past') {
      return NextResponse.json({ error: '时间块范围无效或已过期' }, { status: 400 })
    }
    if (result.reason === 'not_found') {
      return NextResponse.json({ error: '目标或步骤不存在' }, { status: 404 })
    }
    return NextResponse.json(
      { error: result.reason === 'closed' ? '步骤已完成，无法再接受' : '该时段已被日历事件占用' },
      { status: 409 }
    )
  }
  return NextResponse.json(result, { status: result.reused ? 200 : 201 })
}
