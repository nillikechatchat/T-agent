import {
  confirmEvaluationCandidate,
  rejectEvaluationCandidate,
} from '@/lib/evolution/evaluation-dataset'
import { advanceEvolutionFlywheel } from '@/lib/evolution/flywheel'

export const PERSONAL_CANDIDATE_ACTIONS = ['accept', 'reject'] as const
export type PersonalCandidateAction = (typeof PERSONAL_CANDIDATE_ACTIONS)[number]

export interface PersonalCandidateReviewResult {
  ok: boolean
  reason?: 'not_found' | 'invalid'
  action?: PersonalCandidateAction
  evaluationCaseId?: string
  datasetVersion?: number
  advanced?: boolean
}

/**
 * Personal 数据飞轮候选的一键确认默认断言：
 * 只约束延迟与输出长度上限，不绑定具体措辞，避免误伤正常回复。
 */
export function buildDefaultPersonalAssertions(): Array<{ type: string; value: number }> {
  return [
    { type: 'max_latency_ms', value: 120_000 },
    { type: 'max_tokens', value: 4000 },
  ]
}

export function parsePersonalCandidateAction(value: unknown): PersonalCandidateAction | null {
  return value === 'accept' || value === 'reject' ? value : null
}

/**
 * 一键接受会生成一条评测集样本并尽力推进进化飞轮；拒绝只改候选状态。
 * 两种情况都要求候选仍处于 pending，重复操作返回 not_found。
 */
export async function reviewPersonalCandidate(input: {
  agentId: string
  candidateId: string
  action: PersonalCandidateAction
  actor: string
}): Promise<PersonalCandidateReviewResult> {
  if (input.action === 'reject') {
    const rejected = await rejectEvaluationCandidate(input.agentId, input.candidateId)
    return rejected
      ? { ok: true, action: 'reject', advanced: false }
      : { ok: false, reason: 'not_found', action: 'reject' }
  }
  const evaluationCase = await confirmEvaluationCandidate({
    agentId: input.agentId,
    candidateId: input.candidateId,
    assertions: buildDefaultPersonalAssertions(),
    scoringConfig: { profile: 'personal_flywheel' },
    riskLevel: 'standard',
  })
  if (!evaluationCase) return { ok: false, reason: 'not_found', action: 'accept' }
  let advanced = false
  try {
    const result = await advanceEvolutionFlywheel(input.agentId, input.actor)
    advanced = Boolean(result?.run)
  } catch {
    advanced = false
  }
  return {
    ok: true,
    action: 'accept',
    evaluationCaseId: evaluationCase.id,
    datasetVersion: evaluationCase.datasetVersion,
    advanced,
  }
}
