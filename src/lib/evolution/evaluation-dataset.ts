import { db } from '@/lib/db'

const SENSITIVE_PATTERN = /(?:api[_-]?key|authorization|bearer|token|password)\s*[:=]\s*[^\s,;]+/gi

export function redactEvolutionText(value: string): { value: string; redacted: boolean } {
  const redacted = value.replace(SENSITIVE_PATTERN, '[REDACTED]')
  return { value: redacted, redacted: redacted !== value }
}

export async function createEvaluationCandidate(input: {
  agentId: string
  source: 'user_feedback' | 'auto_score'
  inputSummary: string
  category?: string
  outcome: Record<string, unknown>
}) {
  const summary = redactEvolutionText(input.inputSummary)
  const outcome = redactEvolutionText(JSON.stringify(input.outcome))
  return db.evaluationCandidate.create({
    data: {
      agentId: input.agentId,
      source: input.source,
      inputSummary: summary.value.slice(0, 2000),
      category: input.category || 'general',
      outcome: outcome.value,
      redactionStatus: summary.redacted || outcome.redacted ? 'redacted' : 'clean',
    },
  })
}

export async function confirmEvaluationCandidate(input: {
  agentId: string
  candidateId: string
  assertions: unknown[]
  scoringConfig?: Record<string, unknown>
  riskLevel?: 'standard' | 'high'
}) {
  const candidate = await db.evaluationCandidate.findFirst({
    where: { id: input.candidateId, agentId: input.agentId, status: 'pending' },
  })
  if (!candidate) return null
  const latest = await db.evaluationCase.findFirst({
    where: { agentId: input.agentId },
    orderBy: { datasetVersion: 'desc' },
  })
  const evaluationCase = await db.evaluationCase.create({
    data: {
      agentId: input.agentId,
      sourceId: candidate.id,
      datasetVersion: (latest?.datasetVersion || 0) + 1,
      category: candidate.category,
      input: candidate.inputSummary,
      assertions: JSON.stringify(input.assertions),
      scoringConfig: JSON.stringify(input.scoringConfig || {}),
      riskLevel: input.riskLevel || 'standard',
    },
  })
  await db.evaluationCandidate.update({ where: { id: candidate.id }, data: { status: 'confirmed' } })
  return evaluationCase
}
