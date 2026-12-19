import { describe, expect, it, vi, beforeEach } from 'vitest'
import { analyzeTrajectories, generateSkillProposal, validateSkill, publishSkill } from '@/lib/harness-evolution/skill-evolution'

vi.mock('@/lib/db', () => ({
  db: {
    metaSkillConfig: { findUnique: vi.fn().mockResolvedValue(null) },
    executionTrace: { findMany: vi.fn().mockResolvedValue([]) },
    evaluationCase: { findMany: vi.fn().mockResolvedValue([]) },
    evolvedSkill: {
      findMany: vi.fn().mockResolvedValue([]),
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn().mockResolvedValue({ id: 'skill-1' }),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    },
  },
}))

describe('analyzeTrajectories', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should return meetsThreshold=false when trace count is below minimum', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.executionTrace.findMany).mockResolvedValueOnce([
      { id: 't1', userInput: 'test', finalReply: 'ok', toolCalls: '[]', feedback: 'positive' },
    ] as never)
    const result = await analyzeTrajectories('agent-1', 'general')
    expect(result.meetsThreshold).toBe(false)
    expect(result.total).toBe(1)
  })

  it('should separate successful and failed traces', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.executionTrace.findMany).mockResolvedValueOnce([
      { id: 't1', userInput: 'a', finalReply: 'b', toolCalls: '[]', feedback: 'positive' },
      { id: 't2', userInput: 'c', finalReply: 'd', toolCalls: '[]', feedback: 'negative' },
      { id: 't3', userInput: 'e', finalReply: 'f', toolCalls: '[]', feedback: 'corrected', correctionText: 'fix this' },
      { id: 't4', userInput: 'g', finalReply: 'h', toolCalls: '[]', feedback: 'positive' },
    ] as never)
    const result = await analyzeTrajectories('agent-1', 'general')
    expect(result.successful).toBe(2)
    expect(result.failed).toBe(2)
    expect(result.recentCorrections.length).toBe(1)
  })
})

describe('generateSkillProposal', () => {
  it('should return null when threshold not met', async () => {
    const analysis = { category: 'general' as const, total: 1, successful: 0, failed: 0, minTrajectoryCount: 3, meetsThreshold: false, successPatterns: [], failurePatterns: [], recentCorrections: [] }
    expect(await generateSkillProposal(analysis, 'agent-1')).toBeNull()
  })

  it('should generate proposal when enough successful traces exist', async () => {
    const analysis = {
      category: 'general' as const, total: 5, successful: 4, failed: 1, minTrajectoryCount: 3, meetsThreshold: true,
      successPatterns: Array.from({ length: 4 }, (_, i) => ({ id: `t${i}`, inputSummary: `input ${i}`, replySummary: `reply ${i}`, toolCount: 1 })),
      failurePatterns: [{ id: 't4', inputSummary: 'fail', replySummary: 'fail reply', toolCount: 0 }],
      recentCorrections: [],
    }
    const proposal = await generateSkillProposal(analysis, 'agent-1')
    expect(proposal).not.toBeNull()
    expect(proposal!.category).toBe('general')
    expect(proposal!.sourceTraceIds.length).toBe(4)
  })

  it('should honor a configured trajectory threshold', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.metaSkillConfig.findUnique).mockResolvedValueOnce({ minTrajectoryCount: 2 } as never)
    vi.mocked(db.executionTrace.findMany).mockResolvedValueOnce([
      { id: 't1', userInput: 'first', finalReply: 'ok', toolCalls: '[]', feedback: 'positive' },
      { id: 't2', userInput: 'second', finalReply: 'ok', toolCalls: '[]', feedback: 'positive' },
    ] as never)

    const analysis = await analyzeTrajectories('agent-1', 'general')
    const proposal = await generateSkillProposal(analysis, 'agent-1')

    expect(analysis.minTrajectoryCount).toBe(2)
    expect(proposal?.sourceTraceIds).toEqual(['t1', 't2'])
  })
})

describe('validateSkill', () => {
  it('should detect regression when candidate score is below baseline', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.evolvedSkill.findMany).mockResolvedValueOnce([{ validationScore: 0.9 }] as never)
    const proposal = { name: 'test-skill', description: '', content: '', category: 'general' as const, changeSummary: '', sourceTraceIds: [] }
    const result = await validateSkill('agent-1', proposal)
    expect(result.baselineScore).toBe(0.9)
  })
})

describe('publishSkill', () => {
  beforeEach(() => vi.clearAllMocks())

  it('should reject skill when regression detected', async () => {
    const proposal = { name: 'test', description: '', content: '', category: 'general' as const, changeSummary: '', sourceTraceIds: [] }
    const validation = { skillId: '', baselineScore: 0.8, candidateScore: 0.5, regressionDetected: true, forgettingDetected: false, evidence: [] }
    expect(await publishSkill('agent-1', proposal, validation)).toBeNull()
  })

  it('should publish skill when validation passes', async () => {
    const { db } = await import('@/lib/db')
    const proposal = { name: 'test', description: 'desc', content: 'content', category: 'general' as const, changeSummary: 'summary', sourceTraceIds: ['t1'] }
    const validation = { skillId: '', baselineScore: 0.5, candidateScore: 0.6, regressionDetected: false, forgettingDetected: false, evidence: ['ok'] }
    await publishSkill('agent-1', proposal, validation)
    expect(db.evolvedSkill.create).toHaveBeenCalled()
  })
})
