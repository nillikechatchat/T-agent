import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxFindMany: vi.fn(),
  inboxCount: vi.fn(),
  goalCount: vi.fn(),
  stepCount: vi.fn(),
  stepFindMany: vi.fn(),
  taskCount: vi.fn(),
  candidateCount: vi.fn(),
  candidateGroupBy: vi.fn(),
  candidateFindMany: vi.fn(),
  resolveActiveScheduleMutes: vi.fn(),
  getInboxPatrolOverview: vi.fn(),
  reviewFindMany: vi.fn(),
  traceFindMany: vi.fn(),
  memoryFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: { findMany: mocks.inboxFindMany, count: mocks.inboxCount },
    personalGoal: { count: mocks.goalCount },
    personalGoalStep: { count: mocks.stepCount, findMany: mocks.stepFindMany },
    task: { count: mocks.taskCount },
    personalReviewFeedback: { findMany: mocks.reviewFindMany },
    executionTrace: { findMany: mocks.traceFindMany },
    memoryBlock: { findMany: mocks.memoryFindMany },
    evaluationCandidate: {
      count: mocks.candidateCount,
      groupBy: mocks.candidateGroupBy,
      findMany: mocks.candidateFindMany,
    },
  },
}))
vi.mock('@/lib/personal-schedule-mutes', () => ({
  resolveActiveScheduleMutes: mocks.resolveActiveScheduleMutes,
}))
vi.mock('@/lib/personal-inbox-patrol', () => ({
  getInboxPatrolOverview: mocks.getInboxPatrolOverview,
  DEFAULT_INBOX_PATROL_POLICY: {
    enabled: false,
    minPriority: 'high',
    autoArchive: true,
    autoTask: true,
    maxPerRun: 3,
  },
}))

import {
  buildPersonalInsights,
  compareWeeklyPlanProgress,
  derivePersonalInsights,
} from '@/lib/personal-insights'

const now = new Date(2026, 11, 30, 9, 0, 0)

function planItem(dateKey: string, outcome: 'done' | 'skip' | null, extra: Record<string, unknown> = {}) {
  const updatedAt = `${dateKey}T09:00:00.000Z`
  return {
    externalId: `daily-plan:${dateKey}`,
    status: outcome === 'done' ? 'done' : outcome === 'skip' ? 'archived' : 'unread',
    updatedAt: new Date(updatedAt),
    metadata: JSON.stringify({
      type: 'daily_plan',
      dateKey,
      density: 'standard',
      focusMinutes: 50,
      ...(outcome ? { dailyPlanFeedback: { action: outcome, note: '', at: updatedAt } } : {}),
      ...extra,
    }),
  }
}

describe('personal insights', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.inboxFindMany.mockResolvedValue([
      planItem('2026-12-29', 'done'),
      planItem('2026-12-28', 'skip'),
      planItem('2026-12-27', null, {
        adaptation: { applied: true, reason: 'skip_streak', doneCount: 1, skipCount: 2 },
      }),
      planItem('2026-12-26', 'done'),
    ])
    mocks.inboxCount
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(10)
      .mockResolvedValueOnce(2)
    mocks.goalCount.mockResolvedValue(2)
    mocks.stepCount.mockResolvedValue(7)
    mocks.stepFindMany.mockResolvedValue([])
    mocks.taskCount.mockResolvedValue(4)
    mocks.candidateCount.mockResolvedValue(9)
    mocks.candidateGroupBy.mockResolvedValue([
      { category: 'personal_inbox_email', _count: { _all: 5 } },
      { category: 'personal_daily_plan', _count: { _all: 3 } },
      { category: 'general', _count: { _all: 1 } },
    ])
    mocks.candidateFindMany.mockResolvedValue([
      {
        id: 'cand-1',
        category: 'personal_daily_plan',
        source: 'execution_trace',
        inputSummary: '每日计划 2026-12-29 已完成',
        createdAt: new Date('2026-12-29T09:00:00.000Z'),
      },
      {
        id: 'cand-2',
        category: 'personal_inbox_email',
        source: 'execution_trace',
        inputSummary: '邮件转任务',
        createdAt: new Date('2026-12-28T09:00:00.000Z'),
      },
    ])
    mocks.resolveActiveScheduleMutes.mockResolvedValue([
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
    ])
    mocks.reviewFindMany.mockResolvedValue([])
    mocks.traceFindMany.mockResolvedValue([])
    mocks.memoryFindMany.mockResolvedValue([])
    mocks.getInboxPatrolOverview.mockResolvedValue({
      policy: {
        version: 4,
        enabled: true,
        minPriority: 'high',
        autoArchive: true,
        autoTask: true,
        maxPerRun: 3,
      },
      history: [{
        agentId: 'agent-1',
        dateKey: '2026-12-29',
        ranAt: '2026-12-29T09:00:00.000Z',
        policyVersion: 4,
        scanned: 5,
        triaged: 2,
        failed: 0,
        remainingUntriaged: 0,
        pendingConfirm: [{
          itemId: 'inbox-1', title: '客户回复', priority: 'urgent', actionType: 'reply',
          summary: '', reason: 'reply_suggested', source: 'email', duplicateOf: '',
          linkedGoalId: '', hasReplyDraft: true,
        }],
        applyCandidates: [
          {
            itemId: 'inbox-2', title: '广告归档', priority: 'high', actionType: 'archive',
            summary: '', reason: 'archive', source: 'email', duplicateOf: '',
            linkedGoalId: '', hasReplyDraft: false,
          },
          {
            itemId: 'inbox-3', title: '会议转任务', priority: 'high', actionType: 'task',
            summary: '', reason: 'task_suggested', source: 'matrix', duplicateOf: '',
            linkedGoalId: '', hasReplyDraft: false,
          },
        ],
        counts: {},
        pushed: false,
        autoApplied: {
          processed: 3,
          archived: 2,
          tasksCreated: 1,
          skipped: 0,
          failed: 0,
          byAction: { archive: 2, task: 1 },
          bySource: { email: 2, matrix: 1 },
        },
      }],
      policyHistory: [{
        version: 4,
        capturedAt: '2026-12-29T08:00:00.000Z',
        actor: 'personal_action',
        previous: { version: 3, enabled: true },
        policy: { version: 4, enabled: true },
      }],
      policyEffect: {
        status: 'insufficient_data',
        reasonCode: 'no_baseline_version',
        confidence: 30,
        currentVersion: 4,
        baselineVersion: null,
        currentAdoptionRate: 50,
        baselineAdoptionRate: null,
        currentQualityScore: 0,
        baselineQualityScore: null,
        qualityDelta: null,
        delta: null,
        rollbackVersion: null,
        metrics: [{
          version: 4,
          runs: 1,
          scanned: 5,
          triaged: 2,
          autoApplied: 3,
          manualApplied: 0,
          waiting: 3,
          failed: 0,
          adoptionRate: 50,
        }],
      },
    })
  })

  it('aggregates daily plan trend, rates, and flywheel counters', async () => {
    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })

    expect(insights.agentId).toBe('agent-1')
    expect(insights.windowDays).toBe(14)
    expect(insights.dailyPlan.trend).toHaveLength(7)
    expect(insights.dailyPlan.trend.map((entry) => entry.dateKey)).toEqual([
      '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30',
    ])
    expect(insights.dailyPlan.trend.find((entry) => entry.dateKey === '2026-12-29')?.outcome).toBe('done')
    expect(insights.dailyPlan.trend.find((entry) => entry.dateKey === '2026-12-28')?.outcome).toBe('skip')
    expect(insights.dailyPlan.trend.find((entry) => entry.dateKey === '2026-12-30')?.delivered).toBe(false)
    expect(insights.dailyPlan.done).toBe(2)
    expect(insights.dailyPlan.skipped).toBe(1)
    expect(insights.dailyPlan.completionRate).toBe(67)
    expect(insights.dailyPlan.adaptations).toEqual([
      { dateKey: '2026-12-27', reason: 'skip_streak', density: 'standard' },
    ])
    expect(insights.weekly.current).toEqual({
      startDate: '2026-12-24',
      endDate: '2026-12-30',
      delivered: 4,
      done: 2,
      skipped: 1,
      completionRate: 67,
    })
    expect(insights.weekly.previous).toEqual({
      startDate: '2026-12-17',
      endDate: '2026-12-23',
      delivered: 0,
      done: 0,
      skipped: 0,
      completionRate: 0,
    })
    expect(insights.weekly.riskLevel).toBe('none')
    expect(insights.weekly.completionRateDelta).toBe(0)
    expect(insights.inbox).toEqual({
      total: 15,
      pending: 3,
      done: 10,
      archived: 2,
      convertedToTasks: 5,
    })
    expect(insights.goals).toEqual({ active: 2, stepsCompleted: 7 })
    expect(insights.schedule).toEqual({ acceptedBlocks: 4, activeMutes: 1 })
    expect(insights.patrol).toEqual({
      runs: 1,
      scanned: 5,
      triaged: 2,
      autoApplied: 3,
      pendingConfirm: 1,
      applyCandidates: 2,
      waiting: 3,
      autoApplyRate: 50,
      lastRunAt: '2026-12-29T09:00:00.000Z',
      deliveryPending: 1,
      byAction: {
        archive: { applied: 2, waiting: 1, adoptionRate: 67 },
        task: { applied: 1, waiting: 1, adoptionRate: 50 },
      },
      bySource: [
        { source: 'email', applied: 2, waiting: 1, adoptionRate: 67 },
        { source: 'matrix', applied: 1, waiting: 1, adoptionRate: 50 },
      ],
      policyVersion: 4,
      policyHistory: [{
        version: 4,
        capturedAt: '2026-12-29T08:00:00.000Z',
        actor: 'personal_action',
        previous: { version: 3, enabled: true },
        policy: { version: 4, enabled: true },
      }],
      policyEffect: {
        status: 'insufficient_data',
        reasonCode: 'no_baseline_version',
        confidence: 30,
        currentVersion: 4,
        baselineVersion: null,
        currentAdoptionRate: 50,
        baselineAdoptionRate: null,
        currentQualityScore: 0,
        baselineQualityScore: null,
        qualityDelta: null,
        delta: null,
        rollbackVersion: null,
        metrics: [{
          version: 4,
          runs: 1,
          scanned: 5,
          triaged: 2,
          autoApplied: 3,
          manualApplied: 0,
          waiting: 3,
          failed: 0,
          adoptionRate: 50,
        }],
      },
      recommendation: {
        minPriority: 'high',
        reasonCode: 'balanced',
        confidence: 50,
        currentMinPriority: 'high',
        autoArchive: true,
        autoTask: true,
        currentAutoArchive: true,
        currentAutoTask: true,
        archive: {
          minPriority: 'high',
          currentMinPriority: 'high',
          reasonCode: 'balanced',
          confidence: 30,
        },
        task: {
          minPriority: 'high',
          currentMinPriority: 'high',
          reasonCode: 'insufficient_data',
          confidence: 30,
        },
        sources: [
          {
            source: 'email',
            applied: 2,
            waiting: 1,
            minPriority: 'high',
            currentMinPriority: 'high',
            reasonCode: 'balanced',
            confidence: 30,
          },
          {
            source: 'matrix',
            applied: 1,
            waiting: 1,
            minPriority: 'high',
            currentMinPriority: 'high',
            reasonCode: 'insufficient_data',
            confidence: 30,
          },
        ],
        sourceMinPriority: [],
      },
    })
    expect(insights.flywheel.pendingCandidates).toBe(9)
    expect(insights.flywheel.byCategory).toEqual([
      { category: 'personal_inbox_email', count: 5 },
      { category: 'personal_daily_plan', count: 3 },
      { category: 'general', count: 1 },
    ])
    expect(insights.flywheel.recent).toEqual([
      {
        id: 'cand-1',
        category: 'personal_daily_plan',
        source: 'execution_trace',
        summary: '每日计划 2026-12-29 已完成',
        createdAt: '2026-12-29T09:00:00.000Z',
      },
      {
        id: 'cand-2',
        category: 'personal_inbox_email',
        source: 'execution_trace',
        summary: '邮件转任务',
        createdAt: '2026-12-28T09:00:00.000Z',
      },
    ])
    expect(insights.preferenceMemory).toBeDefined()
    expect(insights.preferenceMemory?.signals[0]).toEqual(expect.objectContaining({
      id: 'schedule:acceptance',
      kind: 'schedule_acceptance',
      status: 'positive',
      confidence: 69,
    }))
    expect(insights.preferenceMemory?.signals.some((signal) => (
      signal.kind === 'plan_density' && signal.status === 'mixed'
    ))).toBe(true)
    expect(insights.preferenceMemory?.clarifications.length).toBeGreaterThan(0)
    expect(insights.preferenceReplay).toBeDefined()
    expect(insights.preferenceReplay?.replays).toHaveLength(2)
    expect(insights.preferenceReplay?.replays.every((entry) => (
      entry.verdict === 'insufficient'
    ))).toBe(true)
    expect(insights.preferenceReplay?.shadow.runs).toBe(0)
    expect(insights.goalReplay).toBeDefined()
    expect(insights.goalReplay?.replays).toEqual([])
    expect(insights.goalReplay?.summary).toContain('等待样本')
    expect(mocks.candidateFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId: 'agent-1', status: 'pending' },
      take: 5,
    }))
    expect(mocks.inboxFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        agentId: 'agent-1',
        externalId: { startsWith: 'daily-plan:' },
      }),
    }))
    expect(mocks.stepCount).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ goal: { agentId: 'agent-1' }, status: 'completed' }),
    }))
    expect(mocks.stepFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        goal: { agentId: 'agent-1', status: { in: ['active', 'waiting_user'] } },
        status: { in: ['completed', 'failed'] },
      }),
      take: 400,
    }))
    expect(insights.insights[0]).toContain('67%')
    expect(insights.insights.join('\n')).toContain('自适应调整：降低密度并缩短专注')
    expect(insights.insights.join('\n')).toContain('1 个目标步骤处于静音')
    expect(insights.insights.join('\n')).toContain('自动应用 3 条')
    expect(insights.insights.join('\n')).toContain('9 条评估候选')
  })

  it('falls back gracefully when auxiliary queries fail', async () => {
    mocks.stepCount.mockRejectedValue(new Error('no relation'))
    mocks.stepFindMany.mockRejectedValue(new Error('no relation'))
    mocks.candidateGroupBy.mockRejectedValue(new Error('db down'))
    mocks.candidateFindMany.mockRejectedValue(new Error('db down'))
    mocks.resolveActiveScheduleMutes.mockRejectedValue(new Error('down'))

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })

    expect(insights.goals.stepsCompleted).toBe(0)
    expect(insights.flywheel.byCategory).toEqual([])
    expect(insights.flywheel.recent).toEqual([])
    expect(insights.schedule.activeMutes).toBe(0)
    expect(insights.goalReplay?.replays).toEqual([])
  })

  it('gates goal advancement from walk-forward step history', async () => {
    mocks.stepFindMany.mockResolvedValue(
      Array.from({ length: 12 }, (_, index) => ({
        goalId: 'goal-x',
        title: `步骤 ${index + 1}`,
        status: index < 2 ? 'completed' : 'failed',
        startedAt: new Date(2026, 11, index + 1, 9, 0, 0),
        goal: { title: '季度规划' },
      }))
    )

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })
    const replay = insights.goalReplay?.replays[0]

    expect(replay).toEqual(expect.objectContaining({
      goalId: 'goal-x',
      goalTitle: '季度规划',
      totalAttempts: 12,
      judgedAttempts: 10,
      verdict: 'not_beneficial',
      recommendation: 'hold',
      gate: 'block',
      suppressed: true,
      recentFailureStreak: 10,
    }))
    expect(replay?.statement).toContain('已暂缓自动推进')
    expect(insights.insights.join('\n')).toContain('自动推进被离线回放暂缓')
    expect(insights.explorationBudget).toEqual(expect.objectContaining({
      percent: 75,
      status: 'cautious',
      reasonCode: 'replay_negative',
      signals: expect.objectContaining({
        goalSuppressed: 1,
        preferenceHold: 0,
      }),
    }))
    expect(insights.explorationBudget?.statement).toContain('收紧探索')
    expect(insights.insights.join('\n')).toContain('收紧探索')
  })

  it('replays weekly review cadence and surfaces reminder replay insights', async () => {
    const weeks = [
      '2026-10-05', '2026-10-12', '2026-10-19', '2026-10-26',
      '2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23',
      '2026-11-30', '2026-12-07', '2026-12-14', '2026-12-21',
      '2026-12-28',
    ]
    const negativeWeeks = new Set(['2026-10-12', '2026-11-09', '2026-12-07'])
    mocks.inboxFindMany.mockResolvedValue([
      ...weeks.map((dateKey) => ({
        externalId: `weekly-review:${dateKey}`,
        status: 'done',
        updatedAt: new Date(`${dateKey}T09:00:00.000Z`),
        metadata: JSON.stringify({ type: 'weekly_review', cadenceWeeks: 1 }),
      })),
      planItem('2026-12-29', 'done'),
    ])
    mocks.reviewFindMany.mockResolvedValue(
      weeks.map((dateKey) => ({
        reviewDateKey: dateKey,
        helpfull: !negativeWeeks.has(dateKey),
        note: '',
        createdAt: new Date(`${dateKey}T10:00:00.000Z`),
      }))
    )

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })
    const replay = insights.reminderReplay?.replays[0]

    expect(replay).toEqual(expect.objectContaining({
      kind: 'reminder_cadence',
      verdict: 'not_beneficial',
      recommendation: 'hold',
      judgedDays: 13,
      matchedDays: 7,
      mismatchDays: 6,
    }))
    expect(replay?.statement).toContain('建议保持每周投递')
    expect(insights.reminderReplay?.summary).toContain('降频未显示收益')
    expect(insights.insights.join('\n')).toContain('提醒频率离线回放显示降频未显示收益')
  })

  it('explains when there is not enough feedback yet', () => {
    const lines = derivePersonalInsights({
      dailyPlan: [{
        dateKey: '2026-12-30', delivered: true, outcome: 'pending',
        density: 'standard', focusMinutes: 50, adaptationReason: '',
      }],
      inbox: { total: 0, pending: 0, done: 0, archived: 0, convertedToTasks: 0 },
      goals: { active: 0, stepsCompleted: 0 },
      schedule: { acceptedBlocks: 0, activeMutes: 0 },
      flywheel: { pendingCandidates: 0, byCategory: [], recent: [] },
    })
    expect(lines).toEqual(['每日计划已投递但还没有反馈，完成或跳过会回流到数据飞轮'])

    const empty = derivePersonalInsights({
      dailyPlan: [],
      inbox: { total: 0, pending: 0, done: 0, archived: 0, convertedToTasks: 0 },
      goals: { active: 0, stepsCompleted: 0 },
      schedule: { acceptedBlocks: 0, activeMutes: 0 },
      flywheel: { pendingCandidates: 0, byCategory: [], recent: [] },
    })
    expect(empty[0]).toContain('数据飞轮还在收集样本')
  })

  it('flags a weekly completion-rate drop and surfaces the warning first', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      planItem('2026-12-28', 'skip'),
      planItem('2026-12-27', 'skip'),
      planItem('2026-12-26', 'skip'),
      planItem('2026-12-20', 'done'),
      planItem('2026-12-19', 'done'),
      planItem('2026-12-18', 'done'),
    ])

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })

    expect(insights.weekly.current.completionRate).toBe(0)
    expect(insights.weekly.previous.completionRate).toBe(100)
    expect(insights.weekly.completionRateDelta).toBe(-100)
    expect(insights.weekly.riskLevel).toBe('risk')
    expect(insights.weekly.message).toContain('较上周下降 100 个百分点')
    expect(insights.insights[0]).toBe(insights.weekly.message)
  })

  it('recommends fine-grained action and source thresholds from patrol outcomes', async () => {
    const pendingArchive = Array.from({ length: 6 }, (_, index) => ({
      itemId: `inbox-${index}`,
      title: `广告 ${index}`,
      priority: 'high' as const,
      actionType: 'archive' as const,
      summary: '',
      reason: 'archive',
      source: 'email',
      duplicateOf: '',
      linkedGoalId: '',
      hasReplyDraft: false,
    }))
    mocks.getInboxPatrolOverview.mockResolvedValue({
      policy: {
        enabled: true,
        minPriority: 'high',
        autoArchive: true,
        autoTask: true,
        archiveMinPriority: 'high',
        taskMinPriority: 'high',
        sourceMinPriority: {},
        maxPerRun: 10,
      },
      history: [{
        agentId: 'agent-1',
        dateKey: '2026-12-29',
        ranAt: '2026-12-29T09:00:00.000Z',
        scanned: 11,
        triaged: 6,
        failed: 0,
        remainingUntriaged: 0,
        pendingConfirm: [],
        applyCandidates: pendingArchive,
        counts: {},
        pushed: false,
        autoApplied: {
          processed: 6,
          archived: 1,
          tasksCreated: 5,
          skipped: 0,
          failed: 0,
          byAction: { archive: 1, task: 5 },
          bySource: { email: 1, matrix: 5 },
        },
      }],
    })

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 7 })

    expect(insights.patrol.bySource).toEqual([
      { source: 'email', applied: 1, waiting: 6, adoptionRate: 14 },
      { source: 'matrix', applied: 5, waiting: 0, adoptionRate: 100 },
    ])
    expect(insights.patrol.recommendation).toEqual(expect.objectContaining({
      minPriority: 'high',
      reasonCode: 'balanced',
      confidence: 85,
      archive: {
        minPriority: 'medium',
        currentMinPriority: 'high',
        reasonCode: 'coverage_gap',
        confidence: 30,
      },
      task: {
        minPriority: 'high',
        currentMinPriority: 'high',
        reasonCode: 'balanced',
        confidence: 50,
      },
      sourceMinPriority: [{ source: 'email', minPriority: 'medium' }],
    }))
    expect(insights.patrol.recommendation.sources[0]).toEqual(expect.objectContaining({
      source: 'email',
      applied: 1,
      waiting: 6,
      minPriority: 'medium',
      currentMinPriority: 'high',
      reasonCode: 'coverage_gap',
      confidence: 30,
    }))
  })

  it('detects patrol policy adoption regression and exposes a rollback target', async () => {
    const digest = (
      version: number,
      ranAt: string,
      autoApplied: number,
      waiting: number
    ) => {
      const items = Array.from({ length: waiting }, (_, index) => ({
        itemId: `inbox-${version}-${index}`,
        title: `待处理 ${index}`,
        priority: 'high' as const,
        actionType: 'archive' as const,
        summary: '',
        reason: 'archive',
        source: 'email',
        duplicateOf: '',
        linkedGoalId: '',
        hasReplyDraft: false,
      }))
      return {
        agentId: 'agent-1',
        dateKey: ranAt.slice(0, 10),
        ranAt,
        policyVersion: version,
        scanned: autoApplied + waiting,
        triaged: 0,
        failed: 0,
        remainingUntriaged: 0,
        pendingConfirm: [],
        applyCandidates: items,
        counts: {},
        pushed: false,
        autoApplied: {
          processed: autoApplied,
          archived: autoApplied,
          tasksCreated: 0,
          skipped: 0,
          failed: 0,
          byAction: { archive: autoApplied, task: 0 },
          bySource: { email: autoApplied },
        },
      }
    }
    mocks.getInboxPatrolOverview.mockResolvedValue({
      policy: {
        version: 3,
        enabled: true,
        minPriority: 'high',
        autoArchive: true,
        autoTask: true,
        archiveMinPriority: 'high',
        taskMinPriority: 'high',
        sourceMinPriority: {},
        maxPerRun: 5,
      },
      history: [
        digest(3, '2026-12-29T09:00:00.000Z', 2, 8),
        digest(2, '2026-12-28T09:00:00.000Z', 7, 3),
      ],
      policyHistory: [
        {
          version: 3,
          capturedAt: '2026-12-28T12:00:00.000Z',
          actor: 'personal_action',
          previous: { version: 2 },
          policy: { version: 3 },
        },
        {
          version: 2,
          capturedAt: '2026-12-27T12:00:00.000Z',
          actor: 'manual',
          previous: { version: 1 },
          policy: { version: 2 },
        },
      ],
    })

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })

    expect(insights.patrol.policyEffect).toEqual({
      status: 'regressed',
      reasonCode: 'quality_and_adoption_regression',
      confidence: 95,
      currentVersion: 3,
      baselineVersion: 2,
      currentAdoptionRate: 20,
      baselineAdoptionRate: 70,
      currentQualityScore: 20,
      baselineQualityScore: 70,
      qualityDelta: -50,
      delta: -50,
      rollbackVersion: 2,
      metrics: [
        {
          version: 3,
          runs: 1,
          scanned: 10,
          triaged: 0,
          autoApplied: 2,
          manualApplied: 0,
          waiting: 8,
          failed: 0,
          adoptionRate: 20,
        },
        {
          version: 2,
          runs: 1,
          scanned: 10,
          triaged: 0,
          autoApplied: 7,
          manualApplied: 0,
          waiting: 3,
          failed: 0,
          adoptionRate: 70,
        },
      ],
    })
    expect(insights.insights.join('\n')).toContain('建议回滚（置信度 95%）')

    const overview = await mocks.getInboxPatrolOverview('agent-1', 10)
    mocks.getInboxPatrolOverview.mockResolvedValue({
      ...overview,
      policyHistory: overview.policyHistory.slice(0, 1),
    })
    const withoutSnapshot = await buildPersonalInsights('agent-1', { now, windowDays: 14 })
    expect(withoutSnapshot.patrol.policyEffect.status).toBe('regressed')
    expect(withoutSnapshot.patrol.policyEffect.rollbackVersion).toBeNull()
    expect(withoutSnapshot.insights.join('\n')).toContain('暂无可回滚快照')
  })

  it('evaluates control and candidate patrol arms while excluding candidate runs from version metrics', async () => {
    const makeDigest = (
      arm: 'control' | 'candidate',
      index: number,
      autoApplied: number,
      waiting: number
    ) => {
      const ranAt = `2026-12-${String(21 + index).padStart(2, '0')}T09:00:00.000Z`
      const waitingItems = Array.from({ length: waiting }, (_, itemIndex) => ({
        itemId: `${arm}-${index}-${itemIndex}`,
        title: `待处理 ${itemIndex}`,
        priority: 'high' as const,
        actionType: 'archive' as const,
        summary: '',
        reason: 'archive',
        source: 'email',
        duplicateOf: '',
        linkedGoalId: '',
        hasReplyDraft: false,
      }))
      return {
        agentId: 'agent-1',
        dateKey: ranAt.slice(0, 10),
        ranAt,
        policyVersion: 2,
        policyExperiment: {
          id: 'exp-1',
          arm,
          controlVersion: 2,
        },
        scanned: autoApplied + waiting,
        triaged: 0,
        failed: 0,
        remainingUntriaged: 0,
        pendingConfirm: [],
        applyCandidates: waitingItems,
        counts: {},
        pushed: false,
        autoApplied: {
          processed: autoApplied,
          archived: autoApplied,
          tasksCreated: 0,
          skipped: 0,
          failed: 0,
          policyVersion: 2,
          byAction: { archive: autoApplied, task: 0 },
          bySource: { email: autoApplied },
        },
      }
    }
    const history = [
      ...Array.from({ length: 4 }, (_, index) => makeDigest('candidate', index, 9, 1)),
      ...Array.from({ length: 4 }, (_, index) => makeDigest('control', index + 4, 5, 5)),
    ]
    mocks.getInboxPatrolOverview.mockResolvedValue({
      policy: {
        version: 2,
        enabled: true,
        minPriority: 'high',
        autoArchive: true,
        autoTask: true,
        archiveMinPriority: 'high',
        taskMinPriority: 'high',
        sourceMinPriority: {},
        maxPerRun: 5,
      },
      history,
      policyHistory: [{
        version: 2,
        capturedAt: '2026-12-20T08:00:00.000Z',
        actor: 'personal_action',
        previous: { version: 1 },
        policy: { version: 2 },
      }],
      experiments: [{
        id: 'exp-1',
        status: 'running',
        startedAt: '2026-12-20T08:00:00.000Z',
        controlVersion: 2,
        controlPolicy: {
          version: 2,
          enabled: true,
          minPriority: 'high',
          autoArchive: true,
          autoTask: true,
          archiveMinPriority: 'high',
          taskMinPriority: 'high',
          sourceMinPriority: {},
          maxPerRun: 5,
        },
        candidatePolicy: {
          version: 2,
          enabled: true,
          minPriority: 'medium',
          autoArchive: true,
          autoTask: true,
          archiveMinPriority: 'medium',
          taskMinPriority: 'high',
          sourceMinPriority: {},
          maxPerRun: 5,
        },
        candidateFingerprint: 'fingerprint',
      }],
    })

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })
    const active = insights.patrol.experiment?.active

    expect(active?.experiment.id).toBe('exp-1')
    expect(active?.evaluation).toEqual(expect.objectContaining({
      experimentId: 'exp-1',
      status: 'improving',
      decision: 'adopt',
      reasonCode: 'quality_gain',
      confidence: 95,
      controlAdoptionRate: 50,
      candidateAdoptionRate: 90,
      controlQualityScore: 50,
      candidateQualityScore: 90,
      adoptionDelta: 40,
      qualityDelta: 40,
      maxDurationDays: 21,
      expired: false,
    }))
    expect((active?.evaluation.elapsedDays ?? 0) + (active?.evaluation.remainingDays ?? 0))
      .toBe(21)
    expect(active?.evaluation.controlMetrics).toEqual(expect.objectContaining({
      arm: 'control',
      runs: 4,
      autoApplied: 20,
      waiting: 20,
      adoptionRate: 50,
    }))
    expect(active?.evaluation.candidateMetrics).toEqual(expect.objectContaining({
      arm: 'candidate',
      runs: 4,
      autoApplied: 36,
      waiting: 4,
      adoptionRate: 90,
    }))
    expect(insights.patrol.policyEffect.metrics[0]).toEqual(expect.objectContaining({
      version: 2,
      runs: 4,
      autoApplied: 20,
      waiting: 20,
      adoptionRate: 50,
    }))
    expect(insights.insights.join('\n')).toContain('巡检 A/B 实验候选质量分 90')
  })

  it('evaluates a multi-candidate patrol series with early convergence', async () => {
    const makeDigest = (
      arm: 'control' | 'candidate',
      candidateId: string | undefined,
      index: number,
      autoApplied: number,
      waiting: number
    ) => {
      const ranAt = `2026-12-${String(26 + index).padStart(2, '0')}T09:00:00.000Z`
      const waitingItems = Array.from({ length: waiting }, (_, itemIndex) => ({
        itemId: `${arm}-${candidateId ?? 'base'}-${index}-${itemIndex}`,
        title: `待处理 ${itemIndex}`,
        priority: 'high' as const,
        actionType: 'archive' as const,
        summary: '',
        reason: 'archive',
        source: 'email',
        duplicateOf: '',
        linkedGoalId: '',
        hasReplyDraft: false,
      }))
      return {
        agentId: 'agent-1',
        dateKey: ranAt.slice(0, 10),
        ranAt,
        policyVersion: 2,
        policyExperiment: {
          id: 'exp-series',
          arm,
          controlVersion: 2,
          ...(candidateId ? { candidateId } : {}),
        },
        scanned: autoApplied + waiting,
        triaged: 0,
        failed: 0,
        remainingUntriaged: 0,
        pendingConfirm: [],
        applyCandidates: waitingItems,
        counts: {},
        pushed: false,
        autoApplied: {
          processed: autoApplied,
          archived: autoApplied,
          tasksCreated: 0,
          skipped: 0,
          failed: 0,
          policyVersion: 2,
          byAction: { archive: autoApplied, task: 0 },
          bySource: { email: autoApplied },
        },
      }
    }
    const policy = {
      version: 2,
      enabled: true,
      minPriority: 'high' as const,
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high' as const,
      taskMinPriority: 'high' as const,
      sourceMinPriority: {},
      maxPerRun: 5,
    }
    const history = [
      ...Array.from({ length: 2 }, (_, index) => (
        makeDigest('candidate', 'candidate-1', index, 9, 1)
      )),
      ...Array.from({ length: 2 }, (_, index) => (
        makeDigest('control', undefined, index + 2, 5, 5)
      )),
    ]
    mocks.getInboxPatrolOverview.mockResolvedValue({
      policy,
      history,
      policyHistory: [],
      experiments: [{
        id: 'exp-series',
        status: 'running',
        startedAt: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
        maxDurationDays: 21,
        controlVersion: 2,
        controlPolicy: policy,
        candidatePolicy: { ...policy, minPriority: 'medium', archiveMinPriority: 'medium' },
        candidateFingerprint: 'candidate-1',
        candidates: [
          {
            id: 'candidate-1',
            policy: { ...policy, minPriority: 'medium', archiveMinPriority: 'medium' },
            fingerprint: 'candidate-1',
          },
          {
            id: 'candidate-2',
            policy: { ...policy, minPriority: 'low', archiveMinPriority: 'low' },
            fingerprint: 'candidate-2',
          },
        ],
      }],
    })

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })
    const active = insights.patrol.experiment?.active

    expect(active?.evaluation).toEqual(expect.objectContaining({
      experimentId: 'exp-series',
      status: 'improving',
      decision: 'adopt',
      reasonCode: 'early_convergence',
      confidence: 95,
      controlAdoptionRate: 50,
      candidateAdoptionRate: 90,
      controlQualityScore: 50,
      candidateQualityScore: 90,
      adoptionDelta: 40,
      qualityDelta: 40,
      series: expect.objectContaining({
        action: 'promote',
        selectedCandidateId: 'candidate-1',
        recommendedCandidateId: 'candidate-1',
        earlyConverged: true,
        exploredCandidates: 0,
        totalCandidates: 2,
      }),
    }))
    expect(active?.evaluation.candidateMetrics).toEqual(expect.objectContaining({
      candidateId: 'candidate-1',
      runs: 2,
      autoApplied: 18,
      waiting: 2,
      adoptionRate: 90,
      qualityScore: 90,
    }))
    expect(active?.evaluation.series?.candidates).toEqual([
      expect.objectContaining({
        candidateId: 'candidate-1',
        recommended: true,
        selected: true,
        qualityDelta: 40,
        adoptionDelta: 40,
      }),
      expect.objectContaining({
        candidateId: 'candidate-2',
        recommended: false,
        selected: false,
        runs: 0,
        qualityScore: 0,
        qualityDelta: -50,
      }),
    ])
    expect(insights.explorationBudget).toEqual(expect.objectContaining({
      percent: 100,
      status: 'neutral',
      reasonCode: 'replay_insufficient',
    }))
    expect(active?.evaluation.series?.explorationBudget).toEqual({
      percent: 100,
      status: 'neutral',
      reasonCode: 'replay_insufficient',
    })
    expect(insights.patrol.policyEffect.metrics[0]).toEqual(expect.objectContaining({
      version: 2,
      runs: 2,
      autoApplied: 10,
      waiting: 10,
      adoptionRate: 50,
    }))
    expect(insights.insights.join('\n')).toContain('提前收敛')
    expect(insights.insights.join('\n')).toContain('candidate-1')
  })

  it('marks an expired patrol experiment for safe stop without changing policy', async () => {
    const policy = {
      version: 2,
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    }
    mocks.getInboxPatrolOverview.mockResolvedValue({
      policy,
      history: [],
      policyHistory: [],
      experiments: [{
        id: 'exp-expired',
        status: 'running',
        startedAt: new Date(now.getTime() - 22 * 86_400_000).toISOString(),
        maxDurationDays: 21,
        controlVersion: 2,
        controlPolicy: policy,
        candidatePolicy: { ...policy, minPriority: 'medium' },
        candidateFingerprint: 'fingerprint',
      }],
    })

    const insights = await buildPersonalInsights('agent-1', { now, windowDays: 14 })
    const active = insights.patrol.experiment?.active

    expect(active?.evaluation).toEqual(expect.objectContaining({
      experimentId: 'exp-expired',
      status: 'insufficient_data',
      decision: 'discard',
      reasonCode: 'max_duration_reached',
      elapsedDays: 22,
      maxDurationDays: 21,
      remainingDays: 0,
      expired: true,
    }))
    expect(insights.patrol.policyVersion).toBe(2)
    const lines = derivePersonalInsights({
      dailyPlan: [],
      inbox: { total: 0, pending: 0, done: 0, archived: 0, convertedToTasks: 0 },
      goals: { active: 0, stepsCompleted: 0 },
      schedule: { acceptedBlocks: 0, activeMutes: 0 },
      patrol: { ...insights.patrol, runs: 1 },
      flywheel: { pendingCandidates: 0, byCategory: [], recent: [] },
    })
    expect(lines.join('\n')).toContain('达到最长运行期限')
  })

  it('compares weekly buckets with watch and low-rate rules', () => {
    const day = (dateKey: string, outcome: 'done' | 'skip' | 'pending'): {
      dateKey: string
      delivered: boolean
      outcome: 'done' | 'skip' | 'pending'
      density: string
      focusMinutes: number | null
      adaptationReason: string
    } => ({
      dateKey,
      delivered: outcome !== 'pending',
      outcome,
      density: 'standard',
      focusMinutes: 50,
      adaptationReason: '',
    })

    const previousWeek = ['17', '18', '19', '20', '21', '22', '23'].map((d) => day(`2026-12-${d}`, 'done'))
    const currentWeek = ['24', '25', '26', '27', '28', '29'].map((d) => day(`2026-12-${d}`, 'done'))
      .concat([day('2026-12-30', 'skip')])

    const watch = compareWeeklyPlanProgress([...previousWeek, ...currentWeek])
    expect(watch.previous.completionRate).toBe(100)
    expect(watch.current.completionRate).toBe(86)
    expect(watch.completionRateDelta).toBe(-14)
    expect(watch.riskLevel).toBe('watch')

    const riskWeek = ['24', '25', '26', '27', '28'].map((d) => day(`2026-12-${d}`, 'done'))
      .concat([day('2026-12-29', 'skip'), day('2026-12-30', 'skip')])
    const risk = compareWeeklyPlanProgress([...previousWeek, ...riskWeek])
    expect(risk.current.completionRate).toBe(71)
    expect(risk.completionRateDelta).toBe(-29)
    expect(risk.riskLevel).toBe('risk')

    const lowRate = compareWeeklyPlanProgress([
      day('2026-12-25', 'done'), day('2026-12-26', 'skip'), day('2026-12-27', 'skip'),
    ])
    expect(lowRate.riskLevel).toBe('risk')
    expect(lowRate.message).toContain('低于 50%')

    const sparse = compareWeeklyPlanProgress([day('2026-12-30', 'skip')])
    expect(sparse.riskLevel).toBe('none')
    expect(sparse.message).toBe('')
  })
})
