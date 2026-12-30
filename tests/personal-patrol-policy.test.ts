import { describe, expect, it } from 'vitest'
import {
  buildInboxPatrolPolicyPatch,
  inboxPatrolRecommendationConfidence,
  type InboxPatrolPolicyRecommendation,
} from '@/lib/personal-patrol-policy'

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
})
