import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { createEvaluationCandidate } from '@/lib/evolution/evaluation-dataset'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const status = new URL(req.url).searchParams.get('status')
  const candidates = await db.evaluationCandidate.findMany({
    where: { agentId: id, ...(status ? { status } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  return NextResponse.json({ candidates })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const traceId = typeof body.traceId === 'string' ? body.traceId.trim() : ''

  if (traceId) {
    const trace = await db.executionTrace.findFirst({ where: { id: traceId, agentId: id } })
    if (!trace) return NextResponse.json({ error: '执行轨迹不存在' }, { status: 404 })
    const candidate = await createEvaluationCandidate({
      agentId: id,
      source: 'execution_trace',
      inputSummary: trace.userInput || trace.finalReply || '执行轨迹样本',
      category: trace.category,
      outcome: {
        traceId: trace.id,
        feedback: trace.feedback || 'negative',
        correctionText: trace.correctionText || '',
        replyPreview: trace.finalReply.slice(0, 1000),
      },
    })
    return NextResponse.json({ candidate }, { status: 201 })
  }

  const inputSummary = typeof body.inputSummary === 'string' ? body.inputSummary.trim() : ''
  if (!inputSummary || inputSummary.length > 2000) {
    return NextResponse.json({ error: 'inputSummary 必填且不超过 2000 字' }, { status: 400 })
  }
  const category = typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 80) : 'general'
  const outcome = body.outcome && typeof body.outcome === 'object' && !Array.isArray(body.outcome)
    ? body.outcome as Record<string, unknown>
    : {}
  const candidate = await createEvaluationCandidate({
    agentId: id,
    source: 'user_feedback',
    inputSummary,
    category,
    outcome,
  })
  return NextResponse.json({ candidate }, { status: 201 })
}
