import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { createPersonalGoal, GOAL_AUTONOMY_LEVELS, listPersonalGoals, type GoalAutonomyLevel } from '@/lib/personal-goals'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const includeCompleted = req.nextUrl.searchParams.get('includeCompleted') !== 'false'
  return NextResponse.json({ goals: await listPersonalGoals(id, includeCompleted) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const title = typeof body.title === 'string' ? body.title.trim() : ''
  if (!title) return NextResponse.json({ error: 'title 必填' }, { status: 400 })
  const deadline = typeof body.deadline === 'string' && body.deadline
    ? new Date(body.deadline)
    : null
  if (deadline && Number.isNaN(deadline.getTime())) {
    return NextResponse.json({ error: 'deadline 格式无效' }, { status: 400 })
  }
  const autonomyLevel = typeof body.autonomyLevel === 'string' && GOAL_AUTONOMY_LEVELS.includes(body.autonomyLevel as GoalAutonomyLevel)
    ? body.autonomyLevel as GoalAutonomyLevel
    : 'confirm'
  const steps = Array.isArray(body.steps)
    ? body.steps
        .filter((step): step is Record<string, unknown> => Boolean(step && typeof step === 'object'))
        .map((step) => ({
          title: typeof step.title === 'string' ? step.title : '',
          description: typeof step.description === 'string' ? step.description : '',
        }))
    : undefined
  const goal = await createPersonalGoal({
    agentId: id,
    createdBy: session.userId,
    title,
    description: typeof body.description === 'string' ? body.description : '',
    successCriteria: typeof body.successCriteria === 'string' ? body.successCriteria : '',
    priority: body.priority === 'urgent' || body.priority === 'high' || body.priority === 'low'
      ? body.priority
      : 'medium',
    autonomyLevel,
    deadline,
    steps,
  })
  return NextResponse.json({ goal }, { status: 201 })
}
