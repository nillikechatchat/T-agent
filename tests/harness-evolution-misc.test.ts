import { describe, expect, it, vi, beforeEach } from 'vitest'
import { autoPromote, autoDemote, autoForget, recordCorrection, getMemoryTierStats } from '@/lib/harness-evolution/memory-manager'
import { getMetaSkillConfig, updateMetaSkillConfig } from '@/lib/harness-evolution/meta-skill'
import { analyzeLowScores, generatePromptOptimization } from '@/lib/harness-evolution/prompt-optimizer'

vi.mock('@/lib/db', () => ({
  db: {
    memory: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({ id: 'm1' }),
      delete: vi.fn().mockResolvedValue({ id: 'm1' }),
      create: vi.fn().mockResolvedValue({ id: 'm1' }),
    },
    memoryRebalanceLog: { create: vi.fn().mockResolvedValue({ id: 'log1' }) },
    metaSkillConfig: {
      findUnique: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue({}),
    },
    executionTrace: { findMany: vi.fn().mockResolvedValue([]) },
    evolvedSkill: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
    },
  },
}))

describe('memory-manager', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should promote memories with high access count', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.memory.findMany).mockResolvedValueOnce([
      { id: 'm1', importance: 0.5, accessCount: 10 },
    ] as never)
    const result = await autoPromote('agent-1', 5)
    expect(result).toEqual(['m1'])
    expect(db.memory.update).toHaveBeenCalled()
    expect(db.memoryRebalanceLog.create).toHaveBeenCalled()
  })

  it('should demote memories with old lastAccessed', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.memory.findMany).mockResolvedValueOnce([
      { id: 'm2', importance: 0.3, accessCount: 1 },
    ] as never)
    const result = await autoDemote('agent-1', 30)
    expect(result).toEqual(['m2'])
  })

  it('should forget cold memories past retention period', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.memory.findMany).mockResolvedValueOnce([
      { id: 'm3', importance: 0.1, accessCount: 0, consolidated: false },
    ] as never)
    const result = await autoForget('agent-1', 90)
    expect(result).toEqual(['m3'])
    expect(db.memory.delete).toHaveBeenCalled()
  })

  it('should protect helpful memories from routine forgetting', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.memory.findMany).mockResolvedValueOnce([
      {
        id: 'm-protected', importance: 0.1, accessCount: 1, consolidated: false,
        helpfulCredits: 1, harmfulCredits: 0,
      },
    ] as never)

    const result = await autoForget('agent-1', 90)

    expect(result).toEqual([])
    expect(db.memory.delete).not.toHaveBeenCalled()
  })

  it('should not promote memories with strong harmful feedback', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.memory.findMany)
      .mockResolvedValueOnce([
        { id: 'm-harmful', importance: 0.5, accessCount: 10, helpfulCredits: 0, harmfulCredits: 1 },
        { id: 'm-normal', importance: 0.5, accessCount: 9, helpfulCredits: 0, harmfulCredits: 0 },
      ] as never)
      .mockResolvedValueOnce([] as never)

    const result = await autoPromote('agent-1', 5)

    expect(result).toEqual(['m-normal'])
  })

  it('should record user corrections as high-priority memories', async () => {
    const { db } = await import('@/lib/db')
    await recordCorrection('agent-1', 'Use pnpm instead of npm')
    expect(db.memory.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ importance: 0.9, tags: 'correction,high_priority' }),
    }))
  })
})

describe('meta-skill', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should return default config when none exists', async () => {
    const config = await getMetaSkillConfig('agent-1')
    expect(config.skillGenerationStrategy).toBe('evo_skill')
    expect(config.validationThreshold).toBe(0.05)
  })

  it('should reject invalid config updates', async () => {
    const result = await updateMetaSkillConfig('agent-1', { validationThreshold: -1 })
    expect(result).toBeNull()
  })

  it('should accept valid config updates', async () => {
    const result = await updateMetaSkillConfig('agent-1', { validationThreshold: 0.1 })
    expect(result).not.toBeNull()
    expect(result!.validationThreshold).toBe(0.1)
  })
})

describe('prompt-optimizer', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should return null when fewer than 3 negative traces', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.executionTrace.findMany).mockResolvedValueOnce([{ id: 't1' }] as never)
    const result = await analyzeLowScores('agent-1')
    expect(result).toBeNull()
  })

  it('should generate optimization when enough negative traces exist', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.executionTrace.findMany).mockResolvedValueOnce([
      { id: 't1', userInput: 'a', finalReply: 'b', correctionText: 'fix1' },
      { id: 't2', userInput: 'c', finalReply: 'd', correctionText: 'fix2' },
      { id: 't3', userInput: 'e', finalReply: 'f', correctionText: null },
    ] as never)
    const result = await generatePromptOptimization('agent-1')
    expect(result).not.toBeNull()
    expect(result!.directions.length).toBeGreaterThanOrEqual(2)
  })
})
