import { describe, expect, it, vi, beforeEach } from 'vitest'
import { summarizeSteps, createExecutionTrace, annotateTraceFeedback } from '@/lib/harness-evolution/trace-service'

vi.mock('@/lib/db', () => ({
  db: {
    executionTrace: {
      create: vi.fn().mockResolvedValue({ id: 'trace-1' }),
      findFirst: vi.fn(),
      update: vi.fn().mockResolvedValue({ id: 'trace-1' }),
      findMany: vi.fn().mockResolvedValue([]),
    },
  },
}))

describe('summarizeSteps', () => {
  it('should return original steps when within limit', () => {
    expect(summarizeSteps(['a', 'b', 'c'], 5)).toEqual(['a', 'b', 'c'])
  })

  it('should truncate middle steps when exceeding limit', () => {
    const result = summarizeSteps(['a', 'b', 'c', 'd', 'e'], 4)
    expect(result.length).toBe(4)
    expect(result[0]).toBe('a')
    expect(result[result.length - 1]).toBe('e')
    expect(result.some((s) => s.includes('omitted'))).toBe(true)
  })
})

describe('createExecutionTrace', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should redact sensitive fields in user input and tool results', async () => {
    const { db } = await import('@/lib/db')
    await createExecutionTrace({
      agentId: 'agent-1', conversationId: 'conv-1',
      userInput: 'api_key=sk-1234567890abcdef', finalReply: 'Done',
      reasoningSteps: [], toolCalls: [{ name: 'search', arguments: { q: 'test' }, result: 'ok', success: true, durationMs: 100 }],
      category: 'general',
    })
    expect(db.executionTrace.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ redactionStatus: 'redacted' }),
    }))
  })

  it('should mark clean traces when no sensitive content detected', async () => {
    const { db } = await import('@/lib/db')
    await createExecutionTrace({
      agentId: 'agent-1', conversationId: 'conv-1',
      userInput: 'Summarize the report', finalReply: 'Here is the summary',
      reasoningSteps: [], toolCalls: [],
      category: 'general',
    })
    expect(db.executionTrace.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ redactionStatus: 'clean' }),
    }))
  })

  it('should isolate traces by agentId', async () => {
    const { db } = await import('@/lib/db')
    await createExecutionTrace({
      agentId: 'agent-2', conversationId: 'conv-2',
      userInput: 'test', finalReply: 'ok',
      reasoningSteps: [], toolCalls: [],
    })
    expect(db.executionTrace.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ agentId: 'agent-2' }),
    }))
  })

  it('should persist normalized memory attribution without memory content', async () => {
    const { db } = await import('@/lib/db')
    await createExecutionTrace({
      agentId: 'agent-1', conversationId: 'conv-1',
      userInput: 'test', finalReply: 'ok', reasoningSteps: [], toolCalls: [],
      retrievalEvidence: [{
        memoryId: 'memory-1', weight: 0.75, source: 'rag', rank: 1,
      }],
    })

    const createCall = vi.mocked(db.executionTrace.create).mock.calls.at(-1)?.[0]
    if (!createCall) throw new Error('expected execution trace create call')
    const evidence = JSON.parse(createCall.data.retrievalEvidence || '[]')
    expect(evidence).toEqual([
      { memoryId: 'memory-1', weight: 1, source: 'rag', rank: 1 },
    ])
    expect(createCall.data.retrievalEvidence || '').not.toContain('secret memory body')
  })
})

describe('annotateTraceFeedback', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should update trace feedback when trace exists and belongs to agent', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.executionTrace.findFirst).mockResolvedValueOnce({ id: 'trace-1', agentId: 'agent-1' } as never)
    await annotateTraceFeedback('trace-1', 'agent-1', 'corrected', 'Use simpler language')
    expect(db.executionTrace.update).toHaveBeenCalled()
  })

  it('should return null when trace does not exist', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.executionTrace.findFirst).mockResolvedValueOnce(null)
    const result = await annotateTraceFeedback('missing', 'agent-1', 'positive')
    expect(result).toBeNull()
    expect(db.executionTrace.update).not.toHaveBeenCalled()
  })
})
