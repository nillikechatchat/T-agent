import { db } from '@/lib/db'
import { createEvaluationCandidate } from '@/lib/evolution/evaluation-dataset'

export type PersonalOutcomeSource =
  | 'goal_completed'
  | 'goal_failed'
  | 'inbox_converted'
  | 'review_negative'
  | 'daily_plan_feedback'
  | 'preference_plan_applied'
  | 'inbox_patrol_applied'
  | 'patrol_experiment_decided'

export interface PersonalOutcomeInput {
  agentId: string
  source: PersonalOutcomeSource
  sourceId: string
  inputSummary: string
  outcome: Record<string, unknown>
  category?: string
}

function outcomeDedupeKey(input: PersonalOutcomeInput): string {
  return `"sourceId":"${input.sourceId.replace(/"/g, '')}"`
}

/**
 * 把 Personal Agent 的执行结果回流为 RSI 数据飞轮的评估候选。
 * 以 outcome.sourceId 幂等去重；已有 pending 候选时复用，不重复创建。
 */
export async function recordPersonalOutcome(input: PersonalOutcomeInput) {
  const existing = await db.evaluationCandidate.findFirst({
    where: {
      agentId: input.agentId,
      status: 'pending',
      outcome: { contains: outcomeDedupeKey(input) },
    },
  })
  if (existing) return existing
  return createEvaluationCandidate({
    agentId: input.agentId,
    source: 'execution_trace',
    inputSummary: input.inputSummary.slice(0, 1000),
    category: input.category || 'personal',
    outcome: { sourceId: input.sourceId, ...input.outcome },
  })
}
