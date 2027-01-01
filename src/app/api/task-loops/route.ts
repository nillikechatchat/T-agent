import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { createTaskLoop, startTaskLoop } from '@/lib/task-loop'
import { requireAgentAccess } from '@/lib/agent-access'
import { enforceUsageQuota } from '@/lib/quota-response'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const status = req.nextUrl.searchParams.get('status')
  const where = {
    ...(status ? { status } : {}),
    ...(session.role === 'admin' ? {} : { createdBy: session.userId }),
  }
  const [taskLoops, agents] = await Promise.all([
    db.taskLoop.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100 }),
    db.agent.findMany({ select: { id: true, name: true } }),
  ])
  const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]))
  return NextResponse.json({
    taskLoops: taskLoops.map((loop) => ({ ...loop, agentName: agentNames.get(loop.agentId) || loop.agentId })),
  })
}

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const body = await req.json().catch(() => null)
  const agentId = typeof body?.agentId === 'string' ? body.agentId : ''
  const conversationId = typeof body?.conversationId === 'string' ? body.conversationId : ''
  const initialInput = typeof body?.initialInput === 'string'
    ? body.initialInput.trim()
    : typeof body?.message === 'string' ? body.message.trim() : ''
  if (!agentId || !initialInput) {
    return NextResponse.json({ error: 'agentId 和 initialInput 必填' }, { status: 400 })
  }
  if (!await requireAgentAccess(agentId, session)) {
    return NextResponse.json({ error: '无权使用该智能体' }, { status: 404 })
  }
  if (conversationId) {
    const conversation = await db.conversation.findUnique({ where: { id: conversationId } })
    if (!conversation || conversation.agentId !== agentId) {
      return NextResponse.json({ error: '会话不存在或不属于该智能体' }, { status: 400 })
    }
    if (session.role !== 'admin' && conversation.createdBy !== session.userId && conversation.createdBy !== '') {
      return NextResponse.json({ error: '无权关联该会话' }, { status: 403 })
    }
  }

  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response

  const id = await createTaskLoop({
    agentId,
    conversationId,
    initialInput,
    maxTurns: Number(body?.maxTurns),
    createdBy: session.userId,
  })
  await startTaskLoop(id)
  return NextResponse.json({ id, status: 'running' }, { status: 201 })
}
