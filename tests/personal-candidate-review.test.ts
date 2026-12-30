import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  confirmEvaluationCandidate: vi.fn(),
  rejectEvaluationCandidate: vi.fn(),
  advanceEvolutionFlywheel: vi.fn(),
}))

vi.mock('@/lib/evolution/evaluation-dataset', () => ({
  confirmEvaluationCandidate: mocks.confirmEvaluationCandidate,
  rejectEvaluationCandidate: mocks.rejectEvaluationCandidate,
}))
vi.mock('@/lib/evolution/flywheel', () => ({
  advanceEvolutionFlywheel: mocks.advanceEvolutionFlywheel,
}))

import {
  buildDefaultPersonalAssertions,
  parsePersonalCandidateAction,
  reviewPersonalCandidate,
} from '@/lib/personal-candidate-review'

describe('personal candidate review', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.confirmEvaluationCandidate.mockResolvedValue({
      id: 'case-1',
      datasetVersion: 3,
    })
    mocks.rejectEvaluationCandidate.mockResolvedValue(true)
    mocks.advanceEvolutionFlywheel.mockResolvedValue({ run: { id: 'run-1' } })
  })

  it('validates actions strictly', () => {
    expect(parsePersonalCandidateAction('accept')).toBe('accept')
    expect(parsePersonalCandidateAction('reject')).toBe('reject')
    expect(parsePersonalCandidateAction('delete')).toBeNull()
    expect(parsePersonalCandidateAction(undefined)).toBeNull()
  })

  it('uses bounded default assertions that do not constrain wording', () => {
    expect(buildDefaultPersonalAssertions()).toEqual([
      { type: 'max_latency_ms', value: 120_000 },
      { type: 'max_tokens', value: 4000 },
    ])
  })

  it('accepts a candidate into the evaluation dataset and advances the flywheel', async () => {
    const result = await reviewPersonalCandidate({
      agentId: 'agent-1',
      candidateId: 'cand-1',
      action: 'accept',
      actor: 'user-1',
    })

    expect(mocks.confirmEvaluationCandidate).toHaveBeenCalledWith({
      agentId: 'agent-1',
      candidateId: 'cand-1',
      assertions: buildDefaultPersonalAssertions(),
      scoringConfig: { profile: 'personal_flywheel' },
      riskLevel: 'standard',
    })
    expect(mocks.advanceEvolutionFlywheel).toHaveBeenCalledWith('agent-1', 'user-1')
    expect(result).toEqual({
      ok: true,
      action: 'accept',
      evaluationCaseId: 'case-1',
      datasetVersion: 3,
      advanced: true,
    })
  })

  it('returns not_found for missing or already processed candidates', async () => {
    mocks.confirmEvaluationCandidate.mockResolvedValue(null)
    const accepted = await reviewPersonalCandidate({
      agentId: 'agent-1',
      candidateId: 'gone',
      action: 'accept',
      actor: 'user-1',
    })
    expect(accepted.ok).toBe(false)
    expect(accepted.reason).toBe('not_found')
    expect(mocks.advanceEvolutionFlywheel).not.toHaveBeenCalled()

    mocks.rejectEvaluationCandidate.mockResolvedValue(false)
    const rejected = await reviewPersonalCandidate({
      agentId: 'agent-1',
      candidateId: 'gone',
      action: 'reject',
      actor: 'user-1',
    })
    expect(rejected).toEqual({ ok: false, reason: 'not_found', action: 'reject' })
  })

  it('rejects a candidate without touching the evolution dataset', async () => {
    const result = await reviewPersonalCandidate({
      agentId: 'agent-1',
      candidateId: 'cand-1',
      action: 'reject',
      actor: 'user-1',
    })
    expect(mocks.rejectEvaluationCandidate).toHaveBeenCalledWith('agent-1', 'cand-1')
    expect(mocks.confirmEvaluationCandidate).not.toHaveBeenCalled()
    expect(result).toEqual({ ok: true, action: 'reject', advanced: false })
  })

  it('keeps the accepted case when flywheel advancement fails', async () => {
    mocks.advanceEvolutionFlywheel.mockRejectedValue(new Error('moonbit unavailable'))
    const result = await reviewPersonalCandidate({
      agentId: 'agent-1',
      candidateId: 'cand-1',
      action: 'accept',
      actor: 'user-1',
    })
    expect(result.ok).toBe(true)
    expect(result.advanced).toBe(false)
    expect(result.evaluationCaseId).toBe('case-1')
  })
})
