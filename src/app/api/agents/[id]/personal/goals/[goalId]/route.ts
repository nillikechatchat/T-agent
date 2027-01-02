import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { deletePersonalGoal, updatePersonalGoalStatus } from '@/lib/personal-goals'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; goalId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, goalId } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const goal = await db.personalGoal.findFirst({
    where: { id: goalId, agentId: id },
    include: { steps: { orderBy: { position: 'asc' } } },
  })
  if (!goal) return NextResponse.json({ error: '目标不存在' }, { status: 404 })
  return NextResponse.json({ goal })
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; goalId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, goalId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (body.status !== 'active' && body.status !== 'paused' && body.status !== 'cancelled') {
    return NextResponse.json({ error: 'status 必须为 active、paused 或 cancelled' }, { status: 400 })
  }
  const goal = await updatePersonalGoalStatus(id, goalId, body.status)
  if (!goal) return NextResponse.json({ error: '目标不存在或当前状态不允许此操作' }, { status: 409 })
  return NextResponse.json({ goal })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; goalId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, goalId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const deleted = await deletePersonalGoal(id, goalId)
  if (!deleted) return NextResponse.json({ error: '目标不存在' }, { status: 404 })
  return NextResponse.json({ ok: true, deletedId: goalId })
}
