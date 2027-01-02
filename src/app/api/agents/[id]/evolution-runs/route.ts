import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { createEvolutionRun } from '@/lib/evolution/orchestrator'
import { executeEvolutionRun } from '@/lib/evolution/run-executor'
import { parseEvolutionBudget } from '@/lib/evolution/types'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const runs = await db.evolutionRun.findMany({
    where: { agentId: id },
    orderBy: { createdAt: 'desc' },
    take: 50,
    include: {
      candidates: {
        orderBy: { createdAt: 'desc' },
        include: { releases: true, _count: { select: { evaluations: true } } },
      },
    },
  })
  return NextResponse.json({ runs })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const budget = parseEvolutionBudget(body.budget)
  const idempotencyKey = typeof body.idempotencyKey === 'string' ? body.idempotencyKey.slice(0, 128) : ''
  const model = typeof body.model === 'string' ? body.model.slice(0, 200) : ''
  if (body.execute === true) {
    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response
  }
  const result = await createEvolutionRun(id, 'manual', budget, session.userId, idempotencyKey, model)
  if (!result.run) {
    return NextResponse.json({
      ...result,
      error: result.status === 'budget_exhausted' ? '当前时间窗口内的进化运行次数已达上限' : '冻结评测样本不足，无法启动进化运行',
    }, { status: 409 })
  }
  if (body.execute === true) {
    const executed = await executeEvolutionRun(id, result.run.id, session.userId)
    return NextResponse.json({ ...result, ...executed, replayed: result.replayed }, { status: 201 })
  }
  return NextResponse.json(result, { status: 201 })
}
