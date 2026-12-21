import { describe, expect, it } from 'vitest'
import {
  getFeedbackAdjustedImportance,
  getMemoryUtility,
  normalizeMemoryEvidence,
  parseMemoryEvidence,
  sumMemoryFeedbackCredits,
} from '@/lib/memory-learning'

describe('memory learning evidence', () => {
  it('normalizes weighted attribution and caps evidence at eight memories', () => {
    const evidence = normalizeMemoryEvidence(
      Array.from({ length: 10 }, (_, index) => ({
        memoryId: `memory-${index}`,
        source: 'rag',
        score: 10 - index,
      }))
    )

    expect(evidence).toHaveLength(8)
    expect(evidence.reduce((sum, item) => sum + item.weight, 0)).toBeCloseTo(1, 5)
    expect(evidence[0].weight).toBeGreaterThan(evidence[7].weight)
    expect(evidence.map((item) => item.rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('deduplicates memory ids and filters invalid or cross-script payloads', () => {
    const evidence = normalizeMemoryEvidence([
      { memoryId: 'memory-1', source: 'rag', weight: 0.8 },
      { memoryId: 'memory-1', source: 'rag', weight: 0.4 },
      { memoryId: '../secret', source: 'rag', weight: 1 },
      { memoryId: 'memory 2', source: 'rag', weight: 1 },
    ])

    expect(evidence).toHaveLength(1)
    expect(evidence[0]).toMatchObject({ memoryId: 'memory-1', source: 'rag', weight: 1 })
  })

  it('parses only attribution fields from persisted JSON', () => {
    const parsed = parseMemoryEvidence(JSON.stringify([
      { memoryId: 'memory-1', weight: 0.6, source: 'rag', content: 'secret memory body' },
      { memoryId: 'memory-2', weight: 0.4, source: 'shared_experience' },
    ]))

    expect(parsed).toHaveLength(2)
    expect(JSON.stringify(parsed)).not.toContain('secret memory body')
    expect(parseMemoryEvidence('not-json')).toEqual([])
    expect(parseMemoryEvidence({})).toEqual([])
  })
})

describe('memory utility', () => {
  it('uses Beta smoothing so sparse feedback stays near neutral', () => {
    expect(getMemoryUtility({ helpfulCredits: 0, harmfulCredits: 0 })).toBe(0.5)
    expect(getMemoryUtility({ helpfulCredits: 1, harmfulCredits: 0 })).toBeCloseTo(2 / 3)
    expect(getMemoryUtility({ helpfulCredits: 0, harmfulCredits: 1 })).toBeCloseTo(1 / 3)
  })

  it('does not alter importance without feedback and applies bounded conservative adjustment', () => {
    expect(getFeedbackAdjustedImportance(0.6, { helpfulCredits: 0, harmfulCredits: 0 })).toBe(0.6)
    const positive = getFeedbackAdjustedImportance(0.6, { helpfulCredits: 4, harmfulCredits: 0 })
    const negative = getFeedbackAdjustedImportance(0.6, { helpfulCredits: 0, harmfulCredits: 4 })
    expect(positive).toBeGreaterThan(0.6)
    expect(negative).toBeLessThan(0.6)
    expect(positive - 0.6).toBeLessThanOrEqual(0.1)
    expect(0.6 - negative).toBeLessThanOrEqual(0.2)
  })

  it('recomputes exact credits from current feedback rows without duplicate increments', () => {
    const rows = [
      { feedback: 'positive', weight: 0.6 },
      { feedback: 'positive', weight: 0.4 },
      { feedback: 'negative', weight: 0.25 },
      { feedback: 'corrected', weight: 0.25 },
      { feedback: 'unknown', weight: 10 },
    ]
    const first = sumMemoryFeedbackCredits(rows)
    const repeated = sumMemoryFeedbackCredits(rows)

    expect(first).toEqual({ helpfulCredits: 1, harmfulCredits: 0.5 })
    expect(repeated).toEqual(first)
  })
})
