import { describe, expect, it } from 'vitest'
import {
  DEFAULT_INBOX_PATROL_POLICY,
  assignInboxPatrolExperimentArm,
  buildInboxPatrolExperimentCandidatePatches,
  buildInboxPatrolPolicyCandidate,
  buildInboxPatrolPolicyPatch,
  buildInboxPatrolBanditHistory,
  buildInboxPatrolCandidateContexts,
  inboxPatrolArmQualityScore,
  inboxPatrolExperimentBanditScore,
  inboxPatrolExperimentTimeState,
  inboxPatrolRecommendationConfidence,
  inboxPatrolExperimentCandidateFingerprint,
  inboxPatrolPoliciesDiffer,
  normalizeInboxPatrolExperimentMaxDurationDays,
  normalizeInboxPatrolPolicy,
  summarizeInboxPatrolPolicyExperiment,
  summarizeInboxPatrolPolicyExperimentSeries,
  summarizeInboxPatrolPolicyVersions,
  inboxPatrolPolicyCandidateFamily,
  type InboxPatrolPolicyExperiment,
  type InboxPatrolPolicyRecommendation,
} from '@/lib/personal-patrol-policy'
import {
  evaluatePatrolPolicyExperimentWithMoonBit,
  selectPatrolPolicyExperimentCandidateWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'

function recommendation(
  overrides: Partial<InboxPatrolPolicyRecommendation> = {}
): InboxPatrolPolicyRecommendation {
  return {
    minPriority: 'high',
    reasonCode: 'balanced',
    confidence: 85,
    currentMinPriority: 'high',
    autoArchive: true,
    autoTask: true,
    currentAutoArchive: true,
    currentAutoTask: true,
    archive: {
      minPriority: 'high',
      currentMinPriority: 'high',
      reasonCode: 'balanced',
      confidence: 60,
    },
    task: {
      minPriority: 'high',
      currentMinPriority: 'high',
      reasonCode: 'balanced',
      confidence: 60,
    },
    sources: [],
    sourceMinPriority: [],
    ...overrides,
  }
}

describe('personal patrol policy adoption', () => {
  it('uses only changed thresholds when calculating adoption confidence', () => {
    expect(inboxPatrolRecommendationConfidence(recommendation())).toBe(0)

    const sourceOnly = recommendation({
      sources: [{
        source: 'email',
        applied: 1,
        waiting: 8,
        minPriority: 'medium',
        currentMinPriority: 'high',
        reasonCode: 'coverage_gap',
        confidence: 45,
      }],
      sourceMinPriority: [{ source: 'email', minPriority: 'medium' }],
    })
    expect(inboxPatrolRecommendationConfidence(sourceOnly)).toBe(45)

    const actionAndSource = recommendation({
      archive: {
        minPriority: 'medium',
        currentMinPriority: 'high',
        reasonCode: 'coverage_gap',
        confidence: 50,
      },
      sources: sourceOnly.sources,
      sourceMinPriority: sourceOnly.sourceMinPriority,
    })
    expect(inboxPatrolRecommendationConfidence(actionAndSource)).toBe(50)
  })

  it('builds a complete policy patch with fine-grained thresholds', () => {
    const result = recommendation({
      minPriority: 'medium',
      autoArchive: true,
      autoTask: false,
      archive: {
        minPriority: 'medium',
        currentMinPriority: 'high',
        reasonCode: 'coverage_gap',
        confidence: 50,
      },
      task: {
        minPriority: 'high',
        currentMinPriority: 'high',
        reasonCode: 'balanced',
        confidence: 60,
      },
      sourceMinPriority: [
        { source: 'email', minPriority: 'medium' },
        { source: 'matrix', minPriority: 'high' },
      ],
    })

    expect(buildInboxPatrolPolicyPatch(result)).toEqual({
      minPriority: 'medium',
      autoArchive: true,
      autoTask: false,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: {
        email: 'medium',
        matrix: 'high',
      },
    })
  })

  it('summarizes version-level adoption, manual corrections, and failures', () => {
    const metrics = summarizeInboxPatrolPolicyVersions([
      {
        policyVersion: 3,
        scanned: 8,
        triaged: 4,
        pendingConfirm: [
          { itemId: 'pending-1' },
          { itemId: 'pending-2' },
          { itemId: 'apply-2' },
        ],
        applyCandidates: [{ itemId: 'apply-1' }, { itemId: 'apply-2' }],
        autoApplied: { processed: 2, failed: 1 },
        appliedItems: [
          { itemId: 'manual-1', mode: 'manual', at: '2026-12-29T09:01:00.000Z' },
          { itemId: 'manual-1', mode: 'manual', at: '2026-12-29T09:01:00.000Z' },
        ],
      },
      {
        policyVersion: 2,
        scanned: 5,
        triaged: 2,
        pendingConfirm: [],
        applyCandidates: [{ itemId: 'old-1' }],
        autoApplied: { processed: 4, failed: 0 },
      },
      {
        scanned: 3,
        triaged: 1,
        pendingConfirm: [],
        applyCandidates: [],
        autoApplied: { processed: 1, failed: 0 },
      },
    ], 3)

    expect(metrics).toEqual([
      {
        version: 3,
        runs: 1,
        scanned: 8,
        triaged: 4,
        autoApplied: 2,
        manualApplied: 1,
        waiting: 4,
        failed: 1,
        adoptionRate: 33,
      },
      {
        version: 2,
        runs: 1,
        scanned: 5,
        triaged: 2,
        autoApplied: 4,
        manualApplied: 0,
        waiting: 1,
        failed: 0,
        adoptionRate: 80,
      },
      {
        version: 1,
        runs: 1,
        scanned: 3,
        triaged: 1,
        autoApplied: 1,
        manualApplied: 0,
        waiting: 0,
        failed: 0,
        adoptionRate: 100,
      },
    ])
  })
})

describe('personal patrol policy experiments', () => {
  it('assigns reproducible date-stable arms across both buckets', () => {
    expect(assignInboxPatrolExperimentArm('exp-1', '2026-12-30'))
      .toBe(assignInboxPatrolExperimentArm('exp-1', '2026-12-30'))
    const arms = new Set(
      Array.from({ length: 24 }, (_, index) => (
        assignInboxPatrolExperimentArm('exp-1', `2027-01-${String(index + 1).padStart(2, '0')}`)
      ))
    )
    expect(arms).toEqual(new Set(['control', 'candidate']))
  })

  it('builds a candidate snapshot without changing the control version', () => {
    const current = normalizeInboxPatrolPolicy({
      ...DEFAULT_INBOX_PATROL_POLICY,
      version: 4,
      enabled: true,
      minPriority: 'high',
    })
    const candidate = buildInboxPatrolPolicyCandidate(current, {
      minPriority: 'medium',
      autoArchive: true,
      autoTask: false,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: { email: 'medium' },
    })

    expect(candidate).toEqual(expect.objectContaining({
      version: 4,
      enabled: true,
      minPriority: 'medium',
      autoTask: false,
      sourceMinPriority: { email: 'medium' },
    }))
    expect(inboxPatrolPoliciesDiffer(current, candidate)).toBe(true)
    expect(inboxPatrolPoliciesDiffer(current, current)).toBe(false)
  })

  it('summarizes each experiment arm with manual corrections and waiting items', () => {
    const metrics = summarizeInboxPatrolPolicyExperiment('exp-1', [
      {
        experiment: { id: 'exp-1', arm: 'control' },
        scanned: 12,
        triaged: 4,
        pendingConfirm: [{ itemId: 'wait-1' }],
        applyCandidates: [{ itemId: 'wait-1' }, { itemId: 'wait-2' }],
        autoApplied: { processed: 5, failed: 1 },
        appliedItems: [{ itemId: 'manual-1', mode: 'manual', at: '2026-12-30T09:00:00.000Z' }],
      },
      {
        experiment: { id: 'exp-1', arm: 'candidate' },
        scanned: 10,
        triaged: 3,
        pendingConfirm: [],
        applyCandidates: [{ itemId: 'wait-c' }],
        autoApplied: { processed: 9, failed: 0 },
      },
      {
        experiment: { id: 'other', arm: 'candidate' },
        scanned: 99,
        triaged: 99,
        pendingConfirm: [],
        applyCandidates: [],
        autoApplied: { processed: 99, failed: 0 },
      },
    ])

    expect(metrics).toEqual([
      {
        arm: 'control',
        runs: 1,
        scanned: 12,
        triaged: 4,
        autoApplied: 5,
        manualApplied: 1,
        waiting: 2,
        failed: 1,
        adoptionRate: 71,
      },
      {
        arm: 'candidate',
        runs: 1,
        scanned: 10,
        triaged: 3,
        autoApplied: 9,
        manualApplied: 0,
        waiting: 1,
        failed: 0,
        adoptionRate: 90,
      },
    ])
  })

  it('evaluates quality-weighted experiment results through MoonBit', () => {
    const result = evaluatePatrolPolicyExperimentWithMoonBit({
      experimentId: 'exp-1',
      elapsedDays: 0,
      maxDurationDays: 21,
      stats: [
        {
          arm: 'control',
          runs: 4,
          autoApplied: 6,
          manualApplied: 0,
          waiting: 4,
          failed: 0,
        },
        {
          arm: 'candidate',
          runs: 4,
          autoApplied: 9,
          manualApplied: 0,
          waiting: 1,
          failed: 0,
        },
      ],
    })

    expect(result).toEqual({
      experimentId: 'exp-1',
      status: 'improving',
      decision: 'adopt',
      reasonCode: 'quality_gain',
      confidence: 95,
      elapsedDays: 0,
      maxDurationDays: 21,
      remainingDays: 21,
      expired: false,
      controlAdoptionRate: 60,
      candidateAdoptionRate: 90,
      controlQualityScore: 60,
      candidateQualityScore: 90,
      adoptionDelta: 30,
      qualityDelta: 30,
    })
  })

  it('marks an expired experiment for discard while keeping strong decisions', () => {
    const expired = evaluatePatrolPolicyExperimentWithMoonBit({
      experimentId: 'exp-expired',
      elapsedDays: 22,
      maxDurationDays: 21,
      stats: [
        {
          arm: 'control',
          runs: 4,
          autoApplied: 5,
          manualApplied: 0,
          waiting: 5,
          failed: 0,
        },
        {
          arm: 'candidate',
          runs: 4,
          autoApplied: 5,
          manualApplied: 0,
          waiting: 5,
          failed: 0,
        },
      ],
    })
    expect(expired).toEqual(expect.objectContaining({
      status: 'stable',
      decision: 'discard',
      reasonCode: 'max_duration_reached',
      elapsedDays: 22,
      maxDurationDays: 21,
      remainingDays: 0,
      expired: true,
    }))

    const winning = evaluatePatrolPolicyExperimentWithMoonBit({
      experimentId: 'exp-expired-winner',
      elapsedDays: 22,
      maxDurationDays: 21,
      stats: [
        {
          arm: 'control',
          runs: 4,
          autoApplied: 6,
          manualApplied: 0,
          waiting: 4,
          failed: 0,
        },
        {
          arm: 'candidate',
          runs: 4,
          autoApplied: 9,
          manualApplied: 0,
          waiting: 1,
          failed: 0,
        },
      ],
    })
    expect(winning).toEqual(expect.objectContaining({
      status: 'improving',
      decision: 'adopt',
      reasonCode: 'quality_gain',
      expired: true,
    }))
  })

  it('normalizes experiment duration and computes elapsed days', () => {
    expect(normalizeInboxPatrolExperimentMaxDurationDays(undefined)).toBe(21)
    expect(normalizeInboxPatrolExperimentMaxDurationDays(0)).toBe(1)
    expect(normalizeInboxPatrolExperimentMaxDurationDays(999)).toBe(60)
    expect(normalizeInboxPatrolExperimentMaxDurationDays(14.4)).toBe(14)

    const now = new Date('2026-12-30T09:00:00.000Z')
    expect(inboxPatrolExperimentTimeState({
      startedAt: '2026-12-09T09:00:00.000Z',
      maxDurationDays: 21,
    }, now)).toEqual({
      elapsedDays: 21,
      maxDurationDays: 21,
      remainingDays: 0,
      expired: true,
    })
    expect(inboxPatrolExperimentTimeState({
      startedAt: '2026-12-29T09:00:00.000Z',
      maxDurationDays: undefined as unknown as number,
    }, now)).toEqual({
      elapsedDays: 1,
      maxDurationDays: 21,
      remainingDays: 20,
      expired: false,
    })
  })

  it('builds distinct full, threshold-first, and global experiment candidates', () => {
    const current = normalizeInboxPatrolPolicy({
      ...DEFAULT_INBOX_PATROL_POLICY,
      version: 4,
      enabled: true,
      minPriority: 'high',
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
    })
    const patches = buildInboxPatrolExperimentCandidatePatches(current, {
      minPriority: 'medium',
      autoArchive: true,
      autoTask: false,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: { email: 'medium' },
    })
    expect(patches).toHaveLength(3)
    const candidates = patches.map((patch) => (
      buildInboxPatrolPolicyCandidate(current, patch)
    ))
    expect(candidates.map((candidate) => candidate.autoTask)).toEqual([false, true, false])
    expect(candidates[0].sourceMinPriority).toEqual({ email: 'medium' })
    expect(candidates[1].sourceMinPriority).toEqual({ email: 'medium' })
    expect(candidates[2].sourceMinPriority).toEqual({})
    expect(candidates[2].taskMinPriority).toBe('medium')
    expect(buildInboxPatrolExperimentCandidatePatches(current, {
      minPriority: current.minPriority,
      autoArchive: current.autoArchive,
      autoTask: current.autoTask,
      archiveMinPriority: current.archiveMinPriority,
      taskMinPriority: current.taskMinPriority,
      sourceMinPriority: current.sourceMinPriority,
    })).toEqual([])
  })

  it('summarizes multi-candidate series metrics with quality, uplift, and bandit scores', () => {
    const current = normalizeInboxPatrolPolicy({
      ...DEFAULT_INBOX_PATROL_POLICY,
      version: 3,
      enabled: true,
      minPriority: 'high',
    })
    const experiment: InboxPatrolPolicyExperiment = {
      id: 'series-1',
      status: 'running',
      startedAt: '2026-12-20T08:00:00.000Z',
      maxDurationDays: 21,
      controlVersion: 3,
      controlPolicy: current,
      candidatePolicy: { ...current, minPriority: 'medium' },
      candidateFingerprint: 'candidate-1',
      candidates: [
        {
          id: 'candidate-1',
          policy: { ...current, minPriority: 'medium' },
          fingerprint: 'candidate-1',
        },
        {
          id: 'candidate-2',
          policy: { ...current, minPriority: 'low' },
          fingerprint: 'candidate-2',
        },
      ],
    }
    const summary = summarizeInboxPatrolPolicyExperimentSeries(experiment, [
      {
        experiment: { id: 'series-1', arm: 'candidate', candidateId: 'candidate-2' },
        scanned: 10,
        triaged: 0,
        pendingConfirm: [],
        applyCandidates: Array.from({ length: 6 }, (_, index) => ({ itemId: `c2-${index}` })),
        autoApplied: { processed: 4, failed: 0 },
      },
      {
        experiment: { id: 'series-1', arm: 'candidate', candidateId: 'candidate-1' },
        scanned: 10,
        triaged: 0,
        pendingConfirm: [],
        applyCandidates: [{ itemId: 'c1-wait' }],
        autoApplied: { processed: 9, failed: 0 },
      },
      {
        experiment: { id: 'series-1', arm: 'candidate' },
        scanned: 20,
        triaged: 0,
        pendingConfirm: [],
        applyCandidates: Array.from({ length: 6 }, (_, index) => ({ itemId: `fallback-${index}` })),
        autoApplied: { processed: 4, failed: 0 },
      },
      {
        experiment: { id: 'series-1', arm: 'control' },
        scanned: 10,
        triaged: 0,
        pendingConfirm: [],
        applyCandidates: Array.from({ length: 5 }, (_, index) => ({ itemId: `control-a-${index}` })),
        autoApplied: { processed: 5, failed: 0 },
      },
      {
        experiment: { id: 'series-1', arm: 'control' },
        scanned: 10,
        triaged: 0,
        pendingConfirm: [],
        applyCandidates: Array.from({ length: 5 }, (_, index) => ({ itemId: `control-b-${index}` })),
        autoApplied: { processed: 5, failed: 0 },
      },
      {
        experiment: { id: 'other', arm: 'control' },
        scanned: 99,
        triaged: 99,
        pendingConfirm: [],
        applyCandidates: [],
        autoApplied: { processed: 99, failed: 0 },
      },
    ])

    expect(summary.currentCandidateId).toBe('candidate-2')
    expect(summary.control).toEqual(expect.objectContaining({
      runs: 2,
      autoApplied: 10,
      waiting: 10,
      adoptionRate: 50,
    }))
    expect(summary.controlQualityScore).toBe(50)
    expect(inboxPatrolArmQualityScore(summary.control)).toBe(50)
    expect(summary.candidates[0]).toEqual(expect.objectContaining({
      candidateId: 'candidate-1',
      runs: 2,
      autoApplied: 13,
      waiting: 7,
      adoptionRate: 65,
      qualityScore: 65,
      adoptionDelta: 15,
      qualityDelta: 15,
    }))
    expect(summary.candidates[0].banditScore).toBe(
      inboxPatrolExperimentBanditScore(summary.candidates[0], summary.control)
    )
    expect(summary.candidates[1]).toEqual(expect.objectContaining({
      candidateId: 'candidate-2',
      runs: 1,
      autoApplied: 4,
      waiting: 6,
      adoptionRate: 40,
      qualityScore: 40,
      adoptionDelta: -10,
      qualityDelta: -10,
    }))
  })

  it('selects early-converging candidates through the MoonBit bridge', () => {
    const result = selectPatrolPolicyExperimentCandidateWithMoonBit({
      experimentId: 'series-1',
      elapsedDays: 2,
      maxDurationDays: 21,
      control: {
        runs: 4,
        autoApplied: 5,
        manualApplied: 0,
        waiting: 5,
        failed: 0,
      },
      candidates: [
        {
          candidateId: 'candidate-1',
          runs: 2,
          autoApplied: 9,
          manualApplied: 0,
          waiting: 1,
          failed: 0,
        },
        {
          candidateId: 'candidate-2',
          runs: 0,
          autoApplied: 0,
          manualApplied: 0,
          waiting: 0,
          failed: 0,
        },
      ],
    })
    expect(result).toEqual(expect.objectContaining({
      experimentId: 'series-1',
      action: 'promote',
      decision: 'adopt',
      status: 'improving',
      reasonCode: 'early_convergence',
      earlyConverged: true,
      selectedCandidateId: 'candidate-1',
      recommendedCandidateId: 'candidate-1',
      controlAdoptionRate: 50,
      candidateAdoptionRate: 90,
      controlQualityScore: 50,
      candidateQualityScore: 90,
      qualityDelta: 40,
      adoptionDelta: 40,
      exploredCandidates: 0,
      totalCandidates: 2,
    }))
    expect(result.evaluations).toHaveLength(2)
    expect(result.evaluations[0]).toEqual(expect.objectContaining({
      candidateId: 'candidate-1',
      sample: 10,
      qualityDelta: 40,
      family: '',
      historySource: 'none',
      historyStatus: '',
    }))
  })

  it('classifies patrol candidate policy families for prior matching', () => {
    const current = normalizeInboxPatrolPolicy({
      ...DEFAULT_INBOX_PATROL_POLICY,
      version: 6,
      enabled: true,
      minPriority: 'high',
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
    })
    const patches = buildInboxPatrolExperimentCandidatePatches(current, {
      minPriority: 'medium',
      autoArchive: true,
      autoTask: false,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: { email: 'medium' },
    })
    expect(patches).toHaveLength(3)
    const candidates = patches.map((patch) => (
      buildInboxPatrolPolicyCandidate(current, patch)
    ))
    expect(candidates.map((candidate) => (
      inboxPatrolPolicyCandidateFamily(candidate, current)
    ))).toEqual(['full', 'threshold_only', 'global_only'])

    const experiment: InboxPatrolPolicyExperiment = {
      id: 'series-contexts',
      status: 'running',
      startedAt: '2026-12-20T08:00:00.000Z',
      maxDurationDays: 21,
      controlVersion: 6,
      controlPolicy: current,
      candidatePolicy: candidates[0],
      candidateFingerprint: inboxPatrolExperimentCandidateFingerprint(candidates[0]),
      candidates: candidates.map((policy, index) => ({
        id: `candidate-${index + 1}`,
        policy,
        fingerprint: inboxPatrolExperimentCandidateFingerprint(policy),
      })),
    }
    const contexts = buildInboxPatrolCandidateContexts(experiment)
    expect(contexts).toHaveLength(3)
    expect(contexts.map((context) => context.family)).toEqual([
      'full',
      'threshold_only',
      'global_only',
    ])
    expect(contexts[1].fingerprint).toBe(
      experiment.candidates?.[1].fingerprint
    )
  })

  it('stamps candidate policy families into bandit history entries', () => {
    const current = normalizeInboxPatrolPolicy({
      ...DEFAULT_INBOX_PATROL_POLICY,
      version: 6,
      enabled: true,
      minPriority: 'high',
    })
    const thresholdPolicy = normalizeInboxPatrolPolicy({
      ...current,
      minPriority: 'medium',
      taskMinPriority: 'high',
    })
    const globalPolicy = normalizeInboxPatrolPolicy({
      ...current,
      minPriority: 'medium',
      archiveMinPriority: 'medium',
      taskMinPriority: 'medium',
      sourceMinPriority: {},
    })
    const history = buildInboxPatrolBanditHistory(
      [
        {
          status: 'adopted',
          controlPolicy: current,
          adoptedCandidateId: 'old-2',
          adoptedVersion: 7,
          candidates: [
            {
              id: 'old-2',
              policy: globalPolicy,
              fingerprint: inboxPatrolExperimentCandidateFingerprint(globalPolicy),
            },
          ],
        },
        {
          status: 'discarded',
          controlPolicy: current,
          candidates: [
            {
              id: 'old-1',
              policy: thresholdPolicy,
              fingerprint: inboxPatrolExperimentCandidateFingerprint(thresholdPolicy),
            },
          ],
        },
      ],
      [
        {
          outcome: JSON.stringify({
            adoptedVersion: 7,
            processed: 8,
            waiting: 2,
            failed: 1,
          }),
        },
      ]
    )
    expect(history).toHaveLength(2)
    expect(history[0]).toEqual(expect.objectContaining({
      candidateId: 'old-2',
      family: 'global_only',
      status: 'adopted',
      sample: 10,
      qualityScore: 60,
    }))
    expect(history[1]).toEqual(expect.objectContaining({
      candidateId: 'old-1',
      family: 'threshold_only',
      status: 'discarded',
      sample: 0,
    }))
  })

  it('resolves cross-experiment fingerprint and family priors through the bridge', () => {
    const current = normalizeInboxPatrolPolicy({
      ...DEFAULT_INBOX_PATROL_POLICY,
      version: 8,
      enabled: true,
      minPriority: 'high',
    })
    const thresholdPolicy = normalizeInboxPatrolPolicy({
      ...current,
      minPriority: 'medium',
      taskMinPriority: 'high',
    })
    const globalPolicy = normalizeInboxPatrolPolicy({
      ...current,
      minPriority: 'medium',
      archiveMinPriority: 'medium',
      taskMinPriority: 'medium',
      sourceMinPriority: {},
    })
    const thresholdFingerprint = inboxPatrolExperimentCandidateFingerprint(thresholdPolicy)
    const history = buildInboxPatrolBanditHistory(
      [
        {
          status: 'discarded',
          controlPolicy: current,
          candidates: [
            { id: 'old-1', policy: thresholdPolicy, fingerprint: thresholdFingerprint },
          ],
        },
      ],
      []
    )
    const selectionInput = {
      experimentId: 'series-priors',
      elapsedDays: 2,
      maxDurationDays: 21,
      control: { runs: 4, autoApplied: 5, manualApplied: 0, waiting: 5, failed: 0 },
      candidates: [
        {
          candidateId: 'candidate-1',
          runs: 2,
          autoApplied: 9,
          manualApplied: 0,
          waiting: 1,
          failed: 0,
        },
        {
          candidateId: 'candidate-2',
          runs: 0,
          autoApplied: 0,
          manualApplied: 0,
          waiting: 0,
          failed: 0,
        },
      ],
      history,
    }
    const withoutContexts = selectPatrolPolicyExperimentCandidateWithMoonBit(selectionInput)
    expect(withoutContexts.evaluations[0]).toEqual(expect.objectContaining({
      candidateId: 'candidate-1',
      historySource: 'none',
    }))

    const withContexts = selectPatrolPolicyExperimentCandidateWithMoonBit({
      ...selectionInput,
      contexts: [
        {
          candidateId: 'candidate-1',
          family: 'global_only',
          fingerprint: thresholdFingerprint,
        },
        {
          candidateId: 'candidate-2',
          family: 'threshold_only',
          fingerprint: inboxPatrolExperimentCandidateFingerprint(globalPolicy),
        },
      ],
    })
    expect(withContexts.evaluations[0]).toEqual(expect.objectContaining({
      candidateId: 'candidate-1',
      family: 'global_only',
      historySource: 'fingerprint',
      historyStatus: 'discarded',
    }))
    expect(withContexts.evaluations[1]).toEqual(expect.objectContaining({
      candidateId: 'candidate-2',
      family: 'threshold_only',
      historySource: 'family',
      historyStatus: 'discarded',
    }))
    expect(withContexts.evaluations[0].banditScore).toBeLessThan(
      withoutContexts.evaluations[0].banditScore
    )
  })
})
