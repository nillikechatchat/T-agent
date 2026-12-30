import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  goalFindMany: vi.fn(),
  taskFindMany: vi.fn(),
  traceFindMany: vi.fn(),
  approvalCount: vi.fn(),
  agentFindMany: vi.fn(),
  inboxUpsert: vi.fn(),
  feedbackFindMany: vi.fn(),
  feedbackUpsert: vi.fn(),
  recordPersonalOutcome: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
}))

const reminderMocks = vi.hoisted(() => ({
  buildReminderReplay: vi.fn(),
}))

vi.mock('@/lib/personal-reminder-replay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/personal-reminder-replay')>()
  return {
    ...actual,
    buildPersonalReminderReplay: reminderMocks.buildReminderReplay,
  }
})

vi.mock('@/lib/db', () => ({
  db: {
    personalGoal: { findMany: mocks.goalFindMany },
    task: { findMany: mocks.taskFindMany },
    executionTrace: { findMany: mocks.traceFindMany },
    approvalSnapshot: { count: mocks.approvalCount },
    agent: { findMany: mocks.agentFindMany },
    personalInboxItem: { upsert: mocks.inboxUpsert },
    personalReviewFeedback: {
      findMany: mocks.feedbackFindMany,
      upsert: mocks.feedbackUpsert,
    },
  },
}))
vi.mock('@/lib/personal-flywheel', () => ({
  recordPersonalOutcome: mocks.recordPersonalOutcome,
}))
vi.mock('@/lib/personal-quiet-hours', () => ({
  isQuietHours: (now: Date, config: { enabled: boolean; start: string; end: string }) => {
    if (!config.enabled) return false
    const current = now.getHours() * 60 + now.getMinutes()
    const toMinutes = (clock: string) => {
      const [hour, minute] = clock.split(':').map(Number)
      return hour * 60 + minute
    }
    const start = toMinutes(config.start)
    const end = toMinutes(config.end)
    return start < end ? current >= start && current < end : current >= start || current < end
  },
  resolveAgentQuietHours: mocks.resolveAgentQuietHours,
}))

import {
  buildPersonalReview,
  pushWeeklyReviews,
  resolveReviewDeliveryPolicy,
  submitReviewFeedback,
} from '@/lib/personal-review'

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
    mocks.feedbackFindMany.mockResolvedValue([])
    mocks.feedbackUpsert.mockResolvedValue({ id: 'feedback-1' })
    mocks.recordPersonalOutcome.mockResolvedValue({ id: 'candidate-1' })
    reminderMocks.buildReminderReplay.mockResolvedValue(null)
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: '',
    })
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

  it('converges next-week focus when the latest review was not helpful', async () => {
    mocks.feedbackFindMany.mockResolvedValue([
      { reviewDateKey: '2026-12-28', helpfull: false, note: '' },
    ])
    const review = await buildPersonalReview('personal-1', { now, days: 7 })

    expect(review.recentFeedback).toHaveLength(1)
    expect(review.nextWeekFocus.length).toBeLessThanOrEqual(3)
    expect(review.nextWeekFocus).toContain('上次复盘帮助有限，本周只保留最高优先级重点')
  })

  it('appends explicit user feedback note to next-week focus', async () => {
    mocks.feedbackFindMany.mockResolvedValue([
      { reviewDateKey: '2026-12-28', helpfull: true, note: '多关注 Rust 学习进度' },
    ])
    const review = await buildPersonalReview('personal-1', { now, days: 7 })

    expect(review.nextWeekFocus.some((item) => item.includes('多关注 Rust 学习进度'))).toBe(true)
  })

  it('upserts review feedback keyed by agent and review date', async () => {
    await submitReviewFeedback('personal-1', '2026-12-28', true, '  有帮助  ')

    expect(mocks.feedbackUpsert).toHaveBeenCalledWith({
      where: { agentId_reviewDateKey: { agentId: 'personal-1', reviewDateKey: '2026-12-28' } },
      create: { agentId: 'personal-1', reviewDateKey: '2026-12-28', helpfull: true, note: '有帮助' },
      update: { helpfull: true, note: '有帮助' },
    })
    expect(mocks.recordPersonalOutcome).not.toHaveBeenCalled()
  })

  it('records negative review feedback as a flywheel outcome', async () => {
    await submitReviewFeedback('personal-1', '2026-12-28', false, '太笼统')

    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      source: 'review_negative',
      sourceId: 'personal-1:2026-12-28',
      category: 'personal_review',
    }))
  })

  it('rejects malformed review feedback date keys', async () => {
    await expect(submitReviewFeedback('personal-1', 'not-a-date', true)).rejects.toThrow('reviewDateKey')
    expect(mocks.feedbackUpsert).not.toHaveBeenCalled()
  })

  it('resolves delivery policy from recent feedback', () => {
    expect(resolveReviewDeliveryPolicy([])).toEqual(expect.objectContaining({ cadenceWeeks: 1, priority: 'medium' }))
    expect(resolveReviewDeliveryPolicy([
      { reviewDateKey: '2026-12-21', helpfull: true, note: '' },
      { reviewDateKey: '2026-12-14', helpfull: true, note: '' },
    ])).toEqual(expect.objectContaining({ cadenceWeeks: 1, priority: 'high' }))
    expect(resolveReviewDeliveryPolicy([
      { reviewDateKey: '2026-12-21', helpfull: false, note: '' },
    ])).toEqual(expect.objectContaining({ cadenceWeeks: 2, priority: 'low' }))
    expect(resolveReviewDeliveryPolicy([
      { reviewDateKey: '2026-12-21', helpfull: true, note: '太频繁了，别每周都发' },
    ])).toEqual(expect.objectContaining({ cadenceWeeks: 2, priority: 'low' }))
  })

  it('lowers weekly review priority after negative feedback', async () => {
    mocks.feedbackFindMany.mockResolvedValue([
      { reviewDateKey: '2026-12-21', helpfull: false, note: '' },
    ])
    const mondayWeek52 = new Date(2026, 11, 21, 8, 0, 0)
    const delivered = await pushWeeklyReviews(mondayWeek52)

    expect(delivered).toBe(1)
    expect(mocks.inboxUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({
        priority: 'medium',
        metadata: expect.stringContaining('"cadenceWeeks":2'),
      }),
    }))
  })

  it('skips delivery on off-weeks when the cadence is two weeks', async () => {
    mocks.feedbackFindMany.mockResolvedValue([
      { reviewDateKey: '2026-12-21', helpfull: false, note: '' },
    ])
    const mondayWeek53 = new Date(2026, 11, 28, 8, 0, 0)
    const delivered = await pushWeeklyReviews(mondayWeek53)

    expect(delivered).toBe(0)
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('blocks automatic cadence reduction when reminder replay holds', async () => {
    mocks.feedbackFindMany.mockResolvedValue([
      { reviewDateKey: '2026-12-21', helpfull: false, note: '' },
    ])
    reminderMocks.buildReminderReplay.mockResolvedValue({
      generatedAt: '2026-12-28T08:00:00.000Z',
      windowDays: 180,
      totalReviews: 10,
      totalFeedback: 10,
      summary: '提醒频率离线回放判定 10 周：降频未显示收益',
      replays: [{
        kind: 'reminder_cadence',
        label: '提醒频率',
        candidate: 'feedback_cadence',
        candidateLabel: '反馈驱动降频（隔周）',
        totalReviews: 10,
        coverage: 100,
        judgedDays: 10,
        matchedDays: 6,
        mismatchDays: 4,
        policyEstimatedRate: 40,
        baselineActualRate: 55,
        uplift: -15,
        lowerBound: -28,
        upperBound: -4,
        verdict: 'not_beneficial',
        reasonCode: 'negative_uplift',
        recommendation: 'hold',
        confidence: 70,
        statement: '提醒频率回放判定 10 周：降频未显示收益',
      }],
    })

    const mondayWeek53 = new Date(2026, 11, 28, 8, 0, 0)
    const delivered = await pushWeeklyReviews(mondayWeek53)

    expect(delivered).toBe(1)
    const create = mocks.inboxUpsert.mock.calls.at(-1)?.[0]?.create as { metadata: string }
    const metadata = JSON.parse(create.metadata) as Record<string, unknown>
    expect(metadata.cadenceWeeks).toBe(1)
    expect(metadata.requestedCadenceWeeks).toBe(2)
    expect(metadata.cadenceGate).toEqual({
      gate: 'block',
      reasonCode: 'replay_hold',
      confidence: 70,
    })
    expect(metadata.reminderReplay).toEqual({
      verdict: 'not_beneficial',
      uplift: -15,
      judgedDays: 10,
    })
  })

  it('skips weekly review delivery during quiet hours', async () => {
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: true,
      start: '07:00',
      end: '09:00',
      timezone: '',
    })
    const mondayEight = new Date(2026, 11, 28, 8, 0, 0)
    const delivered = await pushWeeklyReviews(mondayEight)

    expect(delivered).toBe(0)
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })
})
