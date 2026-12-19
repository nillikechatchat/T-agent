import { describe, expect, it, vi, beforeEach } from 'vitest'
import {
  redactEvolutionText,
  createEvaluationCandidate,
  confirmEvaluationCandidate,
  rejectEvaluationCandidate,
  validateEvaluationAssertions,
} from '@/lib/evolution/evaluation-dataset'

vi.mock('@/lib/db', () => ({
  db: {
    evaluationCandidate: {
      create: vi.fn().mockResolvedValue({ id: 'c1' }),
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({}),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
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

  it('redacts quoted JSON fields and bearer credentials without breaking JSON', () => {
    expect(redactEvolutionText('{"token":"secret","note":"keep"}')).toEqual({
      value: '{"token":"[REDACTED]","note":"keep"}', redacted: true,
    })
    expect(redactEvolutionText('Authorization: Bearer abc123.xyz')).toEqual({
      value: '[REDACTED]', redacted: true,
    })
  })
})

describe('validateEvaluationAssertions', () => {
  it('accepts supported deterministic assertions', () => {
    const result = validateEvaluationAssertions([
      { type: 'contains', value: 'ok' },
      { type: 'max_tokens', value: 100 },
      { type: 'regex', value: '^ok$' },
    ])
    expect(result.valid).toBe(true)
    expect(result.assertions).toHaveLength(3)
  })

  it('rejects empty, unknown, mistyped, and invalid regex assertions', () => {
    expect(validateEvaluationAssertions([]).valid).toBe(false)
    expect(validateEvaluationAssertions([{ type: 'tool_call', value: 'shell' }]).valid).toBe(false)
    expect(validateEvaluationAssertions([{ type: 'contains', value: 1 }]).valid).toBe(false)
    expect(validateEvaluationAssertions([{ type: 'max_tokens', value: '100' }]).valid).toBe(false)
    expect(validateEvaluationAssertions([{ type: 'regex', value: '[' }]).valid).toBe(false)
  })
})

describe('rejectEvaluationCandidate', () => {
  it('rejects only a pending candidate scoped to the agent', async () => {
    const { db } = await import('@/lib/db')
    expect(await rejectEvaluationCandidate('agent-1', 'c1')).toBe(true)
    expect(db.evaluationCandidate.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', agentId: 'agent-1', status: 'pending' },
      data: { status: 'rejected' },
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

  it('redacts sensitive structured outcome keys while preserving valid JSON', async () => {
    const { db } = await import('@/lib/db')
    await createEvaluationCandidate({
      agentId: 'agent-1', source: 'user_feedback',
      inputSummary: 'Feedback sample', outcome: { token: 'secret-value', note: 'keep me' },
    })
    const data = vi.mocked(db.evaluationCandidate.create).mock.calls.at(-1)?.[0]?.data as { outcome: string; redactionStatus: string }
    expect(data.redactionStatus).toBe('redacted')
    expect(JSON.parse(data.outcome)).toEqual({ token: '[REDACTED]', note: 'keep me' })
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
    expect(db.evaluationCandidate.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'c1', agentId: 'agent-1', status: 'pending' }, data: { status: 'confirmed' },
    }))
  })

  it('does not create a duplicate frozen case when the candidate claim loses a race', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.evaluationCandidate.findFirst).mockResolvedValueOnce({
      id: 'c1', agentId: 'agent-1', category: 'general', inputSummary: 'test',
    } as never)
    vi.mocked(db.evaluationCandidate.updateMany).mockResolvedValueOnce({ count: 0 } as never)
    const result = await confirmEvaluationCandidate({
      agentId: 'agent-1', candidateId: 'c1',
      assertions: [{ type: 'contains', value: 'expected' }],
    })
    expect(result).toBeNull()
    expect(db.evaluationCase.create).not.toHaveBeenCalled()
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
