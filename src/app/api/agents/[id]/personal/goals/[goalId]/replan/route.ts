import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { replanPersonalGoal } from '@/lib/personal-goals'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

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
  const goal = await db.personalGoal.findFirst({
    where: { id: goalId, agentId: id },
    select: { id: true },
  })
  if (!goal) return NextResponse.json({ error: '目标不存在' }, { status: 404 })
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const feedback = typeof body.feedback === 'string' ? body.feedback.trim().slice(0, 1500) : ''
  const replanned = await replanPersonalGoal(goalId, feedback)
  if (!replanned) {
    return NextResponse.json(
      { error: '目标正在执行、已结束或已达到最大重规划次数' },
      { status: 409 }
    )
  }
  return NextResponse.json({ goal: replanned })
}
