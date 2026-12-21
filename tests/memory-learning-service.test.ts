import { beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { learnFromTraceFeedback } from '@/lib/memory-learning-service'

vi.mock('@/lib/db', () => ({
  db: {
    memoryFeedback: { findMany: vi.fn() },
    memory: {
      findMany: vi.fn(),
      updateMany: vi.fn(),
      findFirst: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
    },
    $transaction: vi.fn(),
  },
}))

describe('learnFromTraceFeedback', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('only learns from memories owned by the current agent and renormalizes their weights', async () => {
    const tx = {
      memoryFeedback: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        upsert: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([{ feedback: 'positive', weight: 1 }]),
      },
      memory: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    }
    vi.mocked(db.memoryFeedback.findMany).mockResolvedValue([])
    vi.mocked(db.memory.findMany).mockResolvedValue([{ id: 'owned-memory' }] as never)
    vi.mocked(db.$transaction).mockImplementation((async (callback: (client: typeof tx) => unknown) => callback(tx)) as never)

    const result = await learnFromTraceFeedback({
      agentId: 'agent-1',
      traceId: 'trace-1',
      feedback: 'positive',
      evidence: [
        { memoryId: 'owned-memory', weight: 0.5, source: 'rag', rank: 1 },
        { memoryId: 'peer-memory', weight: 0.5, source: 'shared_experience', rank: 2 },
      ],
    })

    expect(result).toMatchObject({ applied: true, memoryCount: 1 })
    expect(tx.memoryFeedback.upsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        agentId: 'agent-1',
        traceId: 'trace-1',
        memoryId: 'owned-memory',
        weight: 1,
      }),
    }))
    expect(tx.memory.updateMany).toHaveBeenCalledWith({
      where: { id: 'owned-memory', agentId: 'agent-1' },
      data: expect.objectContaining({ helpfulCredits: 1, harmfulCredits: 0 }),
    })
    expect(tx.memoryFeedback.upsert).not.toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ memoryId: 'peer-memory' }),
    }))
  })

  it('recomputes balances from the current feedback so changing feedback reverses old credit', async () => {
    const tx = {
      memoryFeedback: {
        deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
        upsert: vi.fn().mockResolvedValue({}),
        findMany: vi.fn().mockResolvedValue([{ feedback: 'negative', weight: 0.8 }]),
      },
      memory: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    }
    vi.mocked(db.memoryFeedback.findMany).mockResolvedValue([{ memoryId: 'memory-1' }] as never)
    vi.mocked(db.memory.findMany).mockResolvedValue([{ id: 'memory-1' }] as never)
    vi.mocked(db.$transaction).mockImplementation((async (callback: (client: typeof tx) => unknown) => callback(tx)) as never)

    await learnFromTraceFeedback({
      agentId: 'agent-1', traceId: 'trace-1', feedback: 'negative',
      evidence: [{ memoryId: 'memory-1', weight: 0.8, source: 'rag', rank: 1 }],
    })

    expect(tx.memory.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ helpfulCredits: 0, harmfulCredits: 0.8 }),
    }))
  })

  it('deduplicates explicit corrections by trace id', async () => {
    vi.mocked(db.memoryFeedback.findMany).mockResolvedValue([])
    vi.mocked(db.memory.findMany).mockResolvedValue([])
    vi.mocked(db.memory.findFirst).mockResolvedValue({ id: 'correction-1' } as never)
    vi.mocked(db.memory.updateMany).mockResolvedValue({ count: 1 })
    vi.mocked(db.$transaction).mockResolvedValue(undefined as never)

    const result = await learnFromTraceFeedback({
      agentId: 'agent-1', traceId: 'trace-1', feedback: 'corrected', evidence: [],
      correctionText: 'Please use pnpm instead',
    })

    expect(result.correctionSaved).toBe(true)
    expect(db.memory.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ agentId: 'agent-1', sourceId: 'trace-1' }),
    }))
    expect(db.memory.create).not.toHaveBeenCalled()
  })
})
