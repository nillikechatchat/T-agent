import { describe, expect, it } from 'vitest'
import {
  DEFAULT_INBOX_PATROL_POLICY,
  assignInboxPatrolExperimentArm,
  buildInboxPatrolPolicyCandidate,
  buildInboxPatrolPolicyPatch,
  inboxPatrolRecommendationConfidence,
  inboxPatrolPoliciesDiffer,
  normalizeInboxPatrolPolicy,
  summarizeInboxPatrolPolicyExperiment,
  summarizeInboxPatrolPolicyVersions,
  type InboxPatrolPolicyRecommendation,
} from '@/lib/personal-patrol-policy'
import { evaluatePatrolPolicyExperimentWithMoonBit } from '@/lib/constraint/moonbit-runtime'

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
      controlAdoptionRate: 60,
      candidateAdoptionRate: 90,
      controlQualityScore: 60,
      candidateQualityScore: 90,
      adoptionDelta: 30,
      qualityDelta: 30,
    })
  })
})
