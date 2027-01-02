import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { createEvaluationCandidate } from '@/lib/evolution/evaluation-dataset'
import { annotateTraceFeedback } from '@/lib/harness-evolution/trace-service'
import { TRACE_FEEDBACKS, type TraceFeedback } from '@/lib/harness-evolution/types'
import { learnFromTraceFeedback, logMemoryLearningFailure } from '@/lib/memory-learning-service'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; traceId: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, traceId } = await params
  if (!await requireAgentWriteAccess(id, session)) return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const feedback = body.feedback
  if (typeof feedback !== 'string' || !TRACE_FEEDBACKS.includes(feedback as TraceFeedback)) {
    return NextResponse.json({ error: 'feedback 必须为 positive、negative 或 corrected' }, { status: 400 })
  }
  const correctionText = typeof body.correctionText === 'string' ? body.correctionText.slice(0, 4000) : undefined
  const trace = await annotateTraceFeedback(traceId, id, feedback as TraceFeedback, correctionText)
  if (!trace) return NextResponse.json({ error: '执行轨迹不存在' }, { status: 404 })

  let memoryLearning = { applied: false, memoryCount: 0, correctionSaved: false }
  try {
    memoryLearning = await learnFromTraceFeedback({
      agentId: id,
      traceId,
      feedback: feedback as TraceFeedback,
      evidence: trace.retrievalEvidence,
      correctionText: trace.correctionText,
      rememberCorrection: body.rememberCorrection !== false,
    })
  } catch (error) {
    logMemoryLearningFailure(id, traceId, error)
  }

  let candidate: Awaited<ReturnType<typeof createEvaluationCandidate>> | null = null
  if (body.createCandidate !== false && (feedback === 'negative' || feedback === 'corrected')) {
    const existing = await db.evaluationCandidate.findFirst({
      where: { agentId: id, status: 'pending', source: 'execution_trace', outcome: { contains: `"traceId":"${traceId}"` } },
    })
    candidate = existing || await createEvaluationCandidate({
      agentId: id,
      source: 'execution_trace',
      inputSummary: trace.userInput || trace.finalReply || '执行轨迹样本',
      category: trace.category,
      outcome: {
        traceId: trace.id,
        feedback: trace.feedback,
        correctionText: trace.correctionText || '',
        replyPreview: trace.finalReply.slice(0, 1000),
      },
    })
  }
  return NextResponse.json({ trace, candidate, memoryLearning })
}
