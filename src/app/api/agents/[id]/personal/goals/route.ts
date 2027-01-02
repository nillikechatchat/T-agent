import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { createPersonalGoal, GOAL_AUTONOMY_LEVELS, listPersonalGoals } from '@/lib/personal-goals'
import { parsePersonalGoalBody } from '@/lib/personal-goal-input'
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
  const parsedInput = parsePersonalGoalBody(body, GOAL_AUTONOMY_LEVELS)
  if (!parsedInput.ok) return NextResponse.json({ error: parsedInput.error }, { status: 400 })
  const { title, description, successCriteria, priority, autonomyLevel, deadline, steps } = parsedInput.value
  const goal = await createPersonalGoal({
    agentId: id,
    createdBy: session.userId,
    title,
    description,
    successCriteria,
    priority,
    autonomyLevel,
    deadline,
    steps,
  })
  return NextResponse.json({ goal }, { status: 201 })
}
