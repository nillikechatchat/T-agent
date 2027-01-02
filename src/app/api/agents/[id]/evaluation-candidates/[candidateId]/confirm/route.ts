import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { confirmEvaluationCandidate, validateEvaluationAssertions } from '@/lib/evolution/evaluation-dataset'
import { advanceEvolutionFlywheel } from '@/lib/evolution/flywheel'
import type { FlywheelAdvanceResult } from '@/lib/evolution/flywheel'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; candidateId: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, candidateId } = await params
  if (!await requireAgentWriteAccess(id, session)) return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const assertionCheck = validateEvaluationAssertions(body.assertions)
  if (!assertionCheck.valid) return NextResponse.json({ error: assertionCheck.error }, { status: 400 })
  const riskLevel = body.riskLevel === 'high' ? 'high' : 'standard'
  const scoringConfig = body.scoringConfig && typeof body.scoringConfig === 'object' && !Array.isArray(body.scoringConfig)
    ? body.scoringConfig as Record<string, unknown>
    : {}
  const evaluationCase = await confirmEvaluationCandidate({
    agentId: id,
    candidateId,
    assertions: assertionCheck.assertions,
    scoringConfig,
    riskLevel,
  })
  if (!evaluationCase) return NextResponse.json({ error: '候选不存在或已处理' }, { status: 409 })
  let flywheel: FlywheelAdvanceResult | null = null
  try {
    flywheel = await advanceEvolutionFlywheel(id, session.userId)
  } catch {
    flywheel = null
  }
  return NextResponse.json({ evaluationCase, flywheel }, { status: 201 })
}
