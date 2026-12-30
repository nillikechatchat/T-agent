import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  goalFindMany: vi.fn(),
  taskFindMany: vi.fn(),
  traceFindMany: vi.fn(),
  approvalCount: vi.fn(),
  agentFindMany: vi.fn(),
  inboxUpsert: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalGoal: { findMany: mocks.goalFindMany },
    task: { findMany: mocks.taskFindMany },
    executionTrace: { findMany: mocks.traceFindMany },
    approvalSnapshot: { count: mocks.approvalCount },
    agent: { findMany: mocks.agentFindMany },
    personalInboxItem: { upsert: mocks.inboxUpsert },
  },
}))

import { buildPersonalReview, pushWeeklyReviews } from '@/lib/personal-review'

describe('personal review', () => {
  const now = new Date('2026-12-30T10:00:00.000Z')

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.goalFindMany.mockResolvedValue([
      {
        id: 'goal-done',
        title: '建立知识库',
        status: 'completed',
        priority: 'high',
        deadline: null,
        updatedAt: new Date('2026-12-29T10:00:00.000Z'),
        steps: [],
      },
      {
        id: 'goal-active',
        title: '学习 Rust',
        status: 'active',
        priority: 'urgent',
        deadline: new Date('2026-12-28T10:00:00.000Z'),
        updatedAt: new Date('2026-12-29T10:00:00.000Z'),
        steps: [{ id: 'step-1', title: '完成练习', status: 'failed' }],
      },
    ])
    mocks.taskFindMany.mockResolvedValue([
      { id: 'task-1', title: '完成整理', status: 'completed', priority: 'high', updatedAt: now },
      { id: 'task-2', title: '失败任务', status: 'failed', priority: 'medium', updatedAt: now },
    ])
    mocks.traceFindMany.mockResolvedValue([
      { feedback: 'positive', correctionText: null, category: 'general' },
      { feedback: 'corrected', correctionText: '更简洁', category: 'general' },
    ])
    mocks.approvalCount.mockResolvedValue(1)
    mocks.agentFindMany.mockResolvedValue([{ id: 'personal-1' }])
    mocks.inboxUpsert.mockResolvedValue({ id: 'inbox-review-1' })
  })

  it('aggregates outcomes, risks, and next-week focus deterministically', async () => {
    const review = await buildPersonalReview('personal-1', { now, days: 7 })

    expect(review.metrics).toEqual({
      completedGoals: 1,
      activeGoals: 1,
      completedTasks: 1,
      failedTasks: 1,
      positiveFeedback: 1,
      negativeFeedback: 0,
      corrections: 1,
      pendingApprovals: 1,
    })
    expect(review.highlights).toContain('完成 1 个长期目标')
    expect(review.risks).toEqual(expect.arrayContaining([
      '1 个任务执行失败，需要复盘阻塞原因',
      '1 个长期目标已超过截止时间',
      '1 个目标步骤失败，等待重试或调整方案',
    ]))
    expect(review.nextWeekFocus[0]).toContain('完成练习')
  })

  it('clamps the review window to a safe range', async () => {
    const review = await buildPersonalReview('personal-1', { now, days: 999 })
    expect(review.windowDays).toBe(30)
  })

  it('delivers a weekly review into the inbox only at Monday 08:00', async () => {
    const mondayEight = new Date(2026, 11, 28, 8, 0, 0)
    const delivered = await pushWeeklyReviews(mondayEight)

    expect(delivered).toBe(1)
    expect(mocks.inboxUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        agentId_source_externalId: {
          agentId: 'personal-1',
          source: 'manual',
          externalId: 'weekly-review:2026-12-28',
        },
      },
      create: expect.objectContaining({
        kind: 'task',
        title: '本周复盘 · 2026-12-28',
        priority: 'high',
      }),
    }))
  })

  it('does not deliver outside the weekly review window', async () => {
    const tuesday = new Date(2026, 11, 29, 8, 0, 0)
    expect(await pushWeeklyReviews(tuesday)).toBe(0)
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })
})
