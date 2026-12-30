import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  candidateFindFirst: vi.fn(),
  createEvaluationCandidate: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    evaluationCandidate: { findFirst: mocks.candidateFindFirst },
  },
}))
vi.mock('@/lib/evolution/evaluation-dataset', () => ({
  createEvaluationCandidate: mocks.createEvaluationCandidate,
}))

import { recordPersonalOutcome } from '@/lib/personal-flywheel'

describe('personal flywheel outcomes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.candidateFindFirst.mockResolvedValue(null)
    mocks.createEvaluationCandidate.mockResolvedValue({ id: 'candidate-1' })
  })

  it('creates an evaluation candidate for a personal outcome', async () => {
    const result = await recordPersonalOutcome({
      agentId: 'personal-1',
      source: 'goal_completed',
      sourceId: 'goal-1',
      inputSummary: '完成个人知识库',
      outcome: { goalTitle: '完成个人知识库', status: 'completed' },
    })

    expect(result).toEqual({ id: 'candidate-1' })
    expect(mocks.createEvaluationCandidate).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      source: 'execution_trace',
      category: 'personal',
      outcome: expect.objectContaining({ sourceId: 'goal-1' }),
    }))
  })

  it('reuses an existing pending candidate with the same source id', async () => {
    mocks.candidateFindFirst.mockResolvedValue({ id: 'candidate-existing' })

    const result = await recordPersonalOutcome({
      agentId: 'personal-1',
      source: 'inbox_converted',
      sourceId: 'inbox-1',
      inputSummary: '投资人邮件',
      outcome: { taskId: 'task-1' },
    })

    expect(result).toEqual({ id: 'candidate-existing' })
    expect(mocks.createEvaluationCandidate).not.toHaveBeenCalled()
  })

  it('quotes and bounds the dedupe key for special source ids', async () => {
    await recordPersonalOutcome({
      agentId: 'personal-1',
      source: 'review_negative',
      sourceId: 'personal-1:2026-12-28',
      inputSummary: '周复盘反馈',
      outcome: {},
    })

    expect(mocks.candidateFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        agentId: 'personal-1',
        status: 'pending',
        outcome: { contains: '"sourceId":"personal-1:2026-12-28"' },
      }),
    }))
  })
})
