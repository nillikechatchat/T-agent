import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import {
  listScheduleMutes,
  removeScheduleMute,
  saveScheduleMutes,
} from '@/lib/personal-schedule-mutes'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

async function resolveOwner(agentId: string, sessionUserId: string): Promise<string> {
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { createdBy: true },
  }).catch(() => null)
  return agent?.createdBy || sessionUserId
}

/**
 * 列出当前智能体仍生效的静音步骤，并附带目标/步骤标题便于展示。
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const owner = await resolveOwner(id, session.userId)
  const mutes = await listScheduleMutes(owner, id)
  if (mutes.length === 0) return NextResponse.json({ mutes: [] })
  const goals = await db.personalGoal.findMany({
    where: { agentId: id, id: { in: Array.from(new Set(mutes.map((mute) => mute.goalId))) } },
    select: {
      id: true,
      title: true,
      steps: { select: { id: true, title: true } },
    },
  })
  const goalTitles = new Map(goals.map((goal) => [goal.id, goal.title]))
  const stepTitles = new Map(goals.flatMap((goal) => (
    goal.steps.map((step) => [`${goal.id}:${step.id}`, step.title] as const)
  )))
  return NextResponse.json({
    mutes: mutes.map((mute) => ({
      goalId: mute.goalId,
      stepId: mute.stepId,
      until: mute.until,
      goalTitle: goalTitles.get(mute.goalId) || '',
      stepTitle: stepTitles.get(`${mute.goalId}:${mute.stepId}`) || '',
    })),
  })
}

/**
 * 手动静音一个目标步骤，默认 24 小时，最多 720 小时。
 */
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
  const goalId = typeof body?.goalId === 'string' ? body.goalId.trim() : ''
  const stepId = typeof body?.stepId === 'string' ? body.stepId.trim() : ''
  if (!goalId || !stepId) {
    return NextResponse.json({ error: 'goalId 与 stepId 必填' }, { status: 400 })
  }
  const rawHours = typeof body?.hours === 'number' && Number.isFinite(body.hours) ? Math.round(body.hours) : 24
  const hours = Math.min(720, Math.max(1, rawHours))
  const owner = await resolveOwner(id, session.userId)
  const now = new Date()
  const until = new Date(now.getTime() + hours * 3_600_000).toISOString()
  const saved = await saveScheduleMutes(owner, id, [{ goalId, stepId, until }], now)
  if (saved === 0) {
    return NextResponse.json({ error: '静音失败' }, { status: 500 })
  }
  return NextResponse.json({ muted: { goalId, stepId, until, hours } }, { status: 201 })
}

/**
 * 解除某个目标步骤的静音；不存在时返回 404。
 */
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const goalId = typeof body?.goalId === 'string' ? body.goalId.trim() : ''
  const stepId = typeof body?.stepId === 'string' ? body.stepId.trim() : ''
  if (!goalId || !stepId) {
    return NextResponse.json({ error: 'goalId 与 stepId 必填' }, { status: 400 })
  }
  const owner = await resolveOwner(id, session.userId)
  const removed = await removeScheduleMute(owner, id, { goalId, stepId })
  if (!removed) return NextResponse.json({ error: '静音不存在' }, { status: 404 })
  return NextResponse.json({ removed: true })
}
