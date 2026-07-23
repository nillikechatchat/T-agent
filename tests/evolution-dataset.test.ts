import { describe, expect, it, vi, beforeEach } from 'vitest'
import { redactEvolutionText, createEvaluationCandidate, confirmEvaluationCandidate } from '@/lib/evolution/evaluation-dataset'

vi.mock('@/lib/db', () => ({
  db: {
    evaluationCandidate: {
      create: vi.fn().mockResolvedValue({ id: 'c1' }),
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
    },
    evaluationCase: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'case1' }),
    },
  },
}))

describe('redactEvolutionText', () => {
  it('should replace credential-like fields before persistence', () => {
    expect(redactEvolutionText('api_key=secret-value and password: hidden')).toEqual({
      value: '[REDACTED] and [REDACTED]', redacted: true,
    })
  })

  it('should preserve ordinary task summaries', () => {
    expect(redactEvolutionText('Summarize the product requirements')).toEqual({
      value: 'Summarize the product requirements', redacted: false,
    })
  })
})

describe('createEvaluationCandidate', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should create evaluation candidate with redacted content', async () => {
    const { db } = await import('@/lib/db')
    await createEvaluationCandidate({
      agentId: 'agent-1', source: 'user_feedback',
      inputSummary: 'Test input with api_key=sk-123',
      category: 'general', outcome: { score: 8 },
    })
    expect(db.evaluationCandidate.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ redactionStatus: 'redacted' }),
    }))
  })

  it('should create clean candidate when no sensitive content', async () => {
    const { db } = await import('@/lib/db')
    await createEvaluationCandidate({
      agentId: 'agent-1', source: 'auto_score',
      inputSummary: 'Summarize the report', outcome: { score: 7 },
    })
    expect(db.evaluationCandidate.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ redactionStatus: 'clean' }),
    }))
  })
})

describe('confirmEvaluationCandidate', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should create evaluation case from pending candidate', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.evaluationCandidate.findFirst).mockResolvedValueOnce({
      id: 'c1', agentId: 'agent-1', category: 'general', inputSummary: 'test',
    } as never)
    const result = await confirmEvaluationCandidate({
      agentId: 'agent-1', candidateId: 'c1',
      assertions: [{ type: 'contains', value: 'expected' }],
      riskLevel: 'standard',
    })
    expect(result).not.toBeNull()
    expect(db.evaluationCase.create).toHaveBeenCalled()
    expect(db.evaluationCandidate.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'c1' }, data: { status: 'confirmed' },
    }))
  })

  it('should return null when candidate not found', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.evaluationCandidate.findFirst).mockResolvedValueOnce(null)
    const result = await confirmEvaluationCandidate({
      agentId: 'agent-1', candidateId: 'missing',
      assertions: [],
    })
    expect(result).toBeNull()
  })
})
