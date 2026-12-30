import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { advancePersonalGoal } from '@/lib/personal-goals'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; goalId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, goalId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const goal = await db.personalGoal.findFirst({ where: { id: goalId, agentId: id }, select: { id: true } })
  if (!goal) return NextResponse.json({ error: '目标不存在' }, { status: 404 })
  const result = await advancePersonalGoal(goalId)
  return NextResponse.json(result)
}
