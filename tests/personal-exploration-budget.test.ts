import { beforeEach, describe, expect, it, vi } from 'vitest'

const replayMocks = vi.hoisted(() => ({
  buildPreferenceReplay: vi.fn(),
  buildGoalReplay: vi.fn(),
}))

vi.mock('@/lib/personal-preference-replay', () => ({
  buildPersonalPreferenceReplay: replayMocks.buildPreferenceReplay,
}))
vi.mock('@/lib/personal-goal-replay', () => ({
  buildPersonalGoalReplay: replayMocks.buildGoalReplay,
}))

import {
  derivePersonalExplorationBudget,
  resolvePersonalExplorationBudget,
  summarizeExplorationBudget,
} from '@/lib/personal-exploration-budget'
import { selectPatrolPolicyExperimentCandidateWithMoonBit } from '@/lib/constraint/moonbit-runtime'
import type { PreferenceReplayReport } from '@/lib/personal-preference-replay'
import type { GoalReplayReport } from '@/lib/personal-goal-replay'

function preferenceReport(
  entries: Array<{
    verdict: 'promising' | 'not_beneficial' | 'inconclusive' | 'insufficient'
    recommendation: 'suggest' | 'clarify' | 'hold'
  }>
): PreferenceReplayReport {
  return {
    generatedAt: '2026-12-30T09:00:00.000Z',
    windowDays: 30,
    totalJudgedDays: 12,
    shadow: { runs: 0, judged: 0, agreement: 0, diverged: 0, agreementRate: 0 },
    summary: '',
    replays: entries.map((entry, index) => ({
      kind: index === 0 ? 'density' : 'focus',
      label: index === 0 ? '计划密度' : '专注时长',
      candidate: index === 0 ? 'detailed' : '50',
      candidateLabel: index === 0 ? '详细' : '50 分钟',
      totalJudgedDays: 12,
      coverage: 80,
      judgedDays: 10,
      matchedDays: 7,
      mismatchDays: 3,
      policyEstimatedRate: 60,
      baselineActualRate: 50,
      uplift: 10,
      lowerBound: -5,
      upperBound: 25,
      verdict: entry.verdict,
      reasonCode: entry.verdict === 'promising' ? 'positive_uplift' : 'uncertain_uplift',
      recommendation: entry.recommendation,
      confidence: 70,
      statement: '',
    })),
  }
}

function goalReport(
  entries: Array<{
    verdict: 'promising' | 'not_beneficial' | 'inconclusive' | 'insufficient'
    gate: 'allow' | 'confirm' | 'block'
  }>
): GoalReplayReport {
  return {
    generatedAt: '2026-12-30T09:00:00.000Z',
    windowDays: 90,
    totalGoals: entries.length,
    summary: '',
    replays: entries.map((entry, index) => ({
      goalId: `goal-${index}`,
      goalTitle: `目标 ${index}`,
      totalAttempts: 6,
      judgedAttempts: 6,
      coverage: 80,
      completedAttempts: 3,
      failedAttempts: 3,
      successRate: 50,
      matchedAttempts: 4,
      mismatchAttempts: 2,
      policyEstimatedRate: 50,
      gatedEstimatedRate: 55,
      uplift: -5,
      lowerBound: -20,
      upperBound: 10,
      verdict: entry.verdict,
      reasonCode: 'uncertain_uplift',
      recommendation: 'clarify',
      confidence: 60,
      gate: entry.gate,
      gateReasonCode: entry.gate === 'block' ? 'failure_streak' : 'evidence_ok',
      gateConfidence: 70,
      suppressed: entry.gate === 'block',
      recentFailureStreak: entry.gate === 'block' ? 3 : 0,
      statement: '',
    })),
  }
}

describe('personal exploration budget', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('defaults to a neutral 100% budget without replay evidence', () => {
    const budget = derivePersonalExplorationBudget({})
    expect(budget.percent).toBe(100)
    expect(budget.status).toBe('neutral')
    expect(budget.reasonCode).toBe('replay_insufficient')
    expect(budget.statement).toContain('100%')
    expect(budget.signals).toEqual({
      preferenceHold: 0,
      preferencePromising: 0,
      preferenceClarify: 0,
      goalSuppressed: 0,
      goalPromising: 0,
      goalConfirm: 0,
    })
  })

  it('tightens the budget when preference replay holds', () => {
    const budget = derivePersonalExplorationBudget({
      preferenceReplay: preferenceReport([
        { verdict: 'not_beneficial', recommendation: 'hold' },
      ]),
    })
    expect(budget.percent).toBe(75)
    expect(budget.status).toBe('cautious')
    expect(budget.reasonCode).toBe('replay_negative')
    expect(budget.signals.preferenceHold).toBe(1)
  })

  it('tightens further when both preference and goal replays are negative', () => {
    const budget = derivePersonalExplorationBudget({
      preferenceReplay: preferenceReport([
        { verdict: 'not_beneficial', recommendation: 'hold' },
      ]),
      goalReplay: goalReport([
        { verdict: 'not_beneficial', gate: 'block' },
      ]),
    })
    expect(budget.percent).toBe(60)
    expect(budget.status).toBe('cautious')
    expect(budget.reasonCode).toBe('replay_negative_strong')
    expect(budget.signals.goalSuppressed).toBe(1)
  })

  it('stays neutral when positive and negative replay signals coexist', () => {
    const budget = derivePersonalExplorationBudget({
      preferenceReplay: preferenceReport([
        { verdict: 'promising', recommendation: 'suggest' },
        { verdict: 'not_beneficial', recommendation: 'hold' },
      ]),
      goalReplay: goalReport([
        { verdict: 'promising', gate: 'allow' },
      ]),
    })
    expect(budget.percent).toBe(95)
    expect(budget.status).toBe('neutral')
    expect(budget.reasonCode).toBe('replay_mixed')
  })

  it('raises the budget when replays show positive uplift', () => {
    const budget = derivePersonalExplorationBudget({
      preferenceReplay: preferenceReport([
        { verdict: 'promising', recommendation: 'suggest' },
      ]),
      goalReplay: goalReport([
        { verdict: 'promising', gate: 'allow' },
      ]),
    })
    expect(budget.percent).toBe(130)
    expect(budget.status).toBe('exploratory')
    expect(budget.reasonCode).toBe('replay_positive_strong')
    expect(budget.statement).toContain('130%')
  })

  it('treats clarify and confirm signals as uncertain', () => {
    const budget = derivePersonalExplorationBudget({
      preferenceReplay: preferenceReport([
        { verdict: 'inconclusive', recommendation: 'clarify' },
      ]),
      goalReplay: goalReport([
        { verdict: 'inconclusive', gate: 'confirm' },
      ]),
    })
    expect(budget.percent).toBe(100)
    expect(budget.status).toBe('neutral')
    expect(budget.reasonCode).toBe('replay_uncertain')
    expect(budget.signals.preferenceClarify).toBe(1)
    expect(budget.signals.goalConfirm).toBe(1)
  })

  it('summarizes the budget for series and outcome attribution', () => {
    const budget = derivePersonalExplorationBudget({})
    expect(summarizeExplorationBudget(budget)).toEqual({
      percent: 100,
      status: 'neutral',
      reasonCode: 'replay_insufficient',
    })
    expect(summarizeExplorationBudget(null)).toBeUndefined()
  })

  it('resolves the budget from replay builders and degrades gracefully', async () => {
    replayMocks.buildPreferenceReplay.mockResolvedValue(
      preferenceReport([{ verdict: 'promising', recommendation: 'suggest' }])
    )
    replayMocks.buildGoalReplay.mockResolvedValue(
      goalReport([{ verdict: 'promising', gate: 'allow' }])
    )
    const budget = await resolvePersonalExplorationBudget('agent-1', { now: new Date() })
    expect(budget.percent).toBe(130)
    expect(budget.status).toBe('exploratory')
    expect(replayMocks.buildPreferenceReplay).toHaveBeenCalledWith(
      'agent-1',
      expect.objectContaining({ now: expect.any(Date) })
    )
    expect(replayMocks.buildGoalReplay).toHaveBeenCalledWith(
      'agent-1',
      expect.objectContaining({ now: expect.any(Date) })
    )

    replayMocks.buildPreferenceReplay.mockRejectedValue(new Error('db down'))
    replayMocks.buildGoalReplay.mockRejectedValue(new Error('db down'))
    const fallback = await resolvePersonalExplorationBudget('agent-1')
    expect(fallback.percent).toBe(100)
    expect(fallback.status).toBe('neutral')
    expect(fallback.reasonCode).toBe('replay_insufficient')
  })
})

describe('patrol selection exploration budget', () => {
  const input = {
    experimentId: 'exp-budget',
    elapsedDays: 2,
    maxDurationDays: 21,
    minRunsPerCandidate: 4,
    currentCandidateId: 'candidate-1',
    control: { runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
    candidates: [
      { candidateId: 'candidate-1', runs: 2, autoApplied: 7, manualApplied: 0, waiting: 3, failed: 0 },
      { candidateId: 'candidate-2', runs: 0, autoApplied: 0, manualApplied: 0, waiting: 0, failed: 0 },
    ],
    history: [
      {
        candidateId: 'candidate-1',
        fingerprint: 'fp-1',
        status: 'adopted' as const,
        adoptedVersion: 5,
        rejected: false,
        sample: 8,
        qualityScore: 90,
      },
      {
        candidateId: 'candidate-2',
        fingerprint: 'fp-2',
        status: 'discarded' as const,
        adoptedVersion: 0,
        rejected: true,
        sample: 0,
        qualityScore: 0,
      },
    ],
  }

  it('passes the budget through the MoonBit bridge and scales exploration bonus', () => {
    const normal = selectPatrolPolicyExperimentCandidateWithMoonBit(input)
    const cautious = selectPatrolPolicyExperimentCandidateWithMoonBit({
      ...input,
      explorationBudgetPercent: 50,
    })
    const exploratory = selectPatrolPolicyExperimentCandidateWithMoonBit({
      ...input,
      explorationBudgetPercent: 150,
    })
    expect(normal.explorationBudgetPercent).toBe(100)
    expect(cautious.explorationBudgetPercent).toBe(50)
    expect(exploratory.explorationBudgetPercent).toBe(150)
    expect(normal.evaluations[0].banditScore).toBe(2857)
    expect(cautious.evaluations[0].banditScore).toBe(2828)
    expect(exploratory.evaluations[0].banditScore).toBe(2885)
    expect(cautious.evaluations[0].qualityDelta).toBe(normal.evaluations[0].qualityDelta)
    expect(cautious.action).toBe(normal.action)
  })

  it('clamps budgets outside the 50-150 range', () => {
    const low = selectPatrolPolicyExperimentCandidateWithMoonBit({
      ...input,
      explorationBudgetPercent: 5,
    })
    const high = selectPatrolPolicyExperimentCandidateWithMoonBit({
      ...input,
      explorationBudgetPercent: 900,
    })
    expect(low.explorationBudgetPercent).toBe(50)
    expect(high.explorationBudgetPercent).toBe(150)
  })
})
