import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  goalFindMany: vi.fn(),
  inboxFindFirst: vi.fn(),
  buildPersonalInsights: vi.fn(),
  buildPersonalSchedule: vi.fn(),
  loadDailyPlanConfig: vi.fn(),
  saveDailyPlanConfig: vi.fn(),
  listActiveActionStates: vi.fn(),
  pushDailyPlanForAgent: vi.fn(),
  retryPersonalGoal: vi.fn(),
  advancePersonalGoal: vi.fn(),
  updatePersonalGoalStatus: vi.fn(),
  acceptScheduleBlock: vi.fn(),
  convertInboxItemToTask: vi.fn(),
  runInboxPatrolForAgent: vi.fn(),
  getInboxPatrolPolicy: vi.fn(),
  saveInboxPatrolPolicy: vi.fn(),
  rollbackInboxPatrolPolicy: vi.fn(),
  startInboxPatrolExperiment: vi.fn(),
  startInboxPatrolExperimentSeries: vi.fn(),
  adoptInboxPatrolExperiment: vi.fn(),
  discardInboxPatrolExperiment: vi.fn(),
  reviewPersonalCandidate: vi.fn(),
  candidateFindFirst: vi.fn(),
  recordPersonalOutcome: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique },
    personalGoal: { findMany: mocks.goalFindMany },
    personalInboxItem: { findFirst: mocks.inboxFindFirst },
    evaluationCandidate: { findFirst: mocks.candidateFindFirst },
  },
}))
vi.mock('@/lib/personal-insights', () => ({
  buildPersonalInsights: mocks.buildPersonalInsights,
}))
vi.mock('@/lib/personal-schedule', () => ({
  buildPersonalSchedule: mocks.buildPersonalSchedule,
  acceptScheduleBlock: mocks.acceptScheduleBlock,
}))
vi.mock('@/lib/personal-daily-plan-prefs', () => ({
  loadDailyPlanConfig: mocks.loadDailyPlanConfig,
  saveDailyPlanConfig: mocks.saveDailyPlanConfig,
}))
vi.mock('@/lib/personal-action-states', () => ({
  listActiveActionStates: mocks.listActiveActionStates,
}))
vi.mock('@/lib/personal-daily-plan', () => ({
  pushDailyPlanForAgent: mocks.pushDailyPlanForAgent,
}))
vi.mock('@/lib/personal-goals', () => ({
  retryPersonalGoal: mocks.retryPersonalGoal,
  advancePersonalGoal: mocks.advancePersonalGoal,
  updatePersonalGoalStatus: mocks.updatePersonalGoalStatus,
}))
vi.mock('@/lib/personal-inbox', () => ({
  convertInboxItemToTask: mocks.convertInboxItemToTask,
}))
vi.mock('@/lib/personal-inbox-patrol', () => ({
  runInboxPatrolForAgent: mocks.runInboxPatrolForAgent,
  getInboxPatrolPolicy: mocks.getInboxPatrolPolicy,
  saveInboxPatrolPolicy: mocks.saveInboxPatrolPolicy,
  rollbackInboxPatrolPolicy: mocks.rollbackInboxPatrolPolicy,
  startInboxPatrolExperiment: mocks.startInboxPatrolExperiment,
  startInboxPatrolExperimentSeries: mocks.startInboxPatrolExperimentSeries,
  adoptInboxPatrolExperiment: mocks.adoptInboxPatrolExperiment,
  discardInboxPatrolExperiment: mocks.discardInboxPatrolExperiment,
}))
vi.mock('@/lib/personal-candidate-review', () => ({
  reviewPersonalCandidate: mocks.reviewPersonalCandidate,
}))
vi.mock('@/lib/personal-flywheel', () => ({
  recordPersonalOutcome: mocks.recordPersonalOutcome,
}))

import { buildPersonalActions, executePersonalAction } from '@/lib/personal-actions'

const now = new Date(2026, 11, 30, 9, 0, 0)
const TODAY = '2026-12-30'

function patrolRecommendation(overrides: Record<string, unknown> = {}) {
  return {
    minPriority: 'high',
    reasonCode: 'balanced',
    confidence: 0,
    currentMinPriority: 'high',
    autoArchive: true,
    autoTask: true,
    currentAutoArchive: true,
    currentAutoTask: true,
    archive: {
      minPriority: 'high',
      currentMinPriority: 'high',
      reasonCode: 'balanced',
      confidence: 0,
    },
    task: {
      minPriority: 'high',
      currentMinPriority: 'high',
      reasonCode: 'balanced',
      confidence: 0,
    },
    sources: [],
    sourceMinPriority: [],
    ...overrides,
  }
}

function mockInsights(options: {
  delivered?: boolean
  riskLevel?: 'none' | 'watch' | 'risk'
  message?: string
  preferenceMemory?: unknown
  preferenceReplay?: unknown
  goalReplay?: unknown
} = {}) {
  const insights = {
    dailyPlan: {
      trend: [{
        dateKey: TODAY,
        delivered: options.delivered ?? true,
        outcome: 'pending',
        density: 'standard',
        focusMinutes: 50,
        adaptationReason: '',
      }],
    },
    weekly: {
      riskLevel: options.riskLevel ?? 'none',
      message: options.message ?? '',
    },
    patrol: {
      runs: 0,
      scanned: 0,
      triaged: 0,
      autoApplied: 0,
      pendingConfirm: 0,
      applyCandidates: 0,
      waiting: 0,
      autoApplyRate: 0,
      lastRunAt: '',
      byAction: {
        archive: { applied: 0, waiting: 0, adoptionRate: 0 },
        task: { applied: 0, waiting: 0, adoptionRate: 0 },
      },
      bySource: [],
      recommendation: patrolRecommendation({
        reasonCode: 'policy_disabled',
        confidence: 0,
        autoArchive: false,
        autoTask: false,
      }),
      policyVersion: 1,
      policyHistory: [],
      policyEffect: {
        status: 'stable' as const,
        reasonCode: 'insufficient_data',
        confidence: 0,
        currentVersion: 1,
        baselineVersion: null,
        currentAdoptionRate: 0,
        baselineAdoptionRate: null,
        delta: null,
        rollbackVersion: null,
        metrics: [],
      },
    },
    ...(options.preferenceMemory ? { preferenceMemory: options.preferenceMemory } : {}),
    ...(options.preferenceReplay ? { preferenceReplay: options.preferenceReplay } : {}),
    ...(options.goalReplay ? { goalReplay: options.goalReplay } : {}),
  }
  mocks.buildPersonalInsights.mockResolvedValue(insights)
  return insights
}

function dailyConfig(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    start: '07:30',
    end: '11:00',
    focusMinutes: 50,
    density: 'standard',
    ...overrides,
  }
}

function goal(overrides: Record<string, unknown> = {}) {
  return {
    id: 'goal-1',
    title: '准备发布',
    status: 'active',
    priority: 'medium',
    autonomyLevel: 'confirm',
    nextReviewAt: new Date(now.getTime() - 60_000),
    steps: [{ id: 'step-1', title: '完成清单', status: 'pending' }],
    ...overrides,
  }
}

function block(overrides: Record<string, unknown> = {}) {
  return {
    id: 'focus:goal-1:step-1',
    kind: 'focus',
    title: '完成清单',
    detail: '准备发布',
    startAt: '2026-12-31T09:00:00.000Z',
    endAt: '2026-12-31T09:50:00.000Z',
    minutes: 50,
    priority: 'medium',
    goalId: 'goal-1',
    stepId: 'step-1',
    source: 'goal_step',
    suggestion: true,
    ...overrides,
  }
}

function preferenceMemory(signals: Array<Record<string, unknown>>) {
  return {
    generatedAt: now.toISOString(),
    windowDays: 30,
    summary: '已从行为与反馈形成 1 条带置信度的偏好信号',
    signals: signals.map((signal) => ({
      id: 'density:concise',
      kind: 'plan_density',
      label: '计划密度',
      statement: '最近「精简」计划完成率 100%（4/4），高于「标准」的 25%',
      status: 'positive',
      confidence: 69,
      sampleSize: 4,
      supportRate: 100,
      evidence: [],
      needsClarification: false,
      ...signal,
    })),
    clarifications: [],
  }
}

function replayReport(kind: 'density' | 'focus', overrides: Record<string, unknown> = {}) {
  return {
    generatedAt: now.toISOString(),
    windowDays: 30,
    totalJudgedDays: 12,
    summary: '离线回放覆盖 1 个偏好维度：1 项显示正向收益，0 项未显示收益',
    shadow: { runs: 3, judged: 3, agreement: 2, diverged: 1, agreementRate: 67 },
    replays: [{
      kind,
      label: kind === 'density' ? '计划密度' : '专注时长',
      candidate: 'concise',
      candidateLabel: '精简',
      totalJudgedDays: 12,
      coverage: 83,
      judgedDays: 10,
      matchedDays: 2,
      mismatchDays: 8,
      policyEstimatedRate: 80,
      baselineActualRate: 60,
      uplift: 20,
      lowerBound: 6,
      upperBound: 34,
      verdict: 'promising',
      reasonCode: 'positive_uplift',
      recommendation: 'suggest',
      confidence: 82,
      statement: '离线回放 10 个判定日（覆盖 83%）：按「精简」估计完成率 80%，实际 60%，提升 +20 个百分点（95% 区间 +6..+34），建议继续推荐',
      ...overrides,
    }],
  }
}

function goalReplayReport(overrides: Record<string, unknown> = {}) {
  return {
    generatedAt: now.toISOString(),
    windowDays: 90,
    totalGoals: 1,
    summary: '目标离线回放覆盖 1 个目标：1 个已暂缓自动推进',
    replays: [{
      goalId: 'goal-1',
      goalTitle: '准备发布',
      totalAttempts: 12,
      judgedAttempts: 10,
      coverage: 83,
      completedAttempts: 2,
      failedAttempts: 10,
      successRate: 17,
      matchedAttempts: 3,
      mismatchAttempts: 7,
      policyEstimatedRate: 20,
      gatedEstimatedRate: 39,
      uplift: -19,
      lowerBound: -28,
      upperBound: -10,
      verdict: 'not_beneficial',
      reasonCode: 'negative_uplift',
      recommendation: 'hold',
      confidence: 80,
      gate: 'block',
      gateReasonCode: 'replay_hold',
      gateConfidence: 80,
      suppressed: true,
      recentFailureStreak: 10,
      statement: '目标执行回放 10 次（覆盖 83%）：自动推进实际成功率 20%，按证据门控估计 39%，下降 19 个百分点（95% 区间 -28..-10），已暂缓自动推进',
      ...overrides,
    }],
  }
}

describe('personal next actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.goalFindMany.mockResolvedValue([])
    mocks.inboxFindFirst.mockResolvedValue(null)
    mocks.candidateFindFirst.mockResolvedValue(null)
    mocks.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      timezone: 'UTC',
      blocks: [],
      unscheduled: [],
    })
    mocks.loadDailyPlanConfig.mockResolvedValue(dailyConfig())
    mocks.saveDailyPlanConfig.mockImplementation(async (_userId: string, config: unknown) => config)
    mocks.listActiveActionStates.mockResolvedValue([])
    mocks.pushDailyPlanForAgent.mockResolvedValue({ delivered: true, itemId: 'inbox-plan' })
    mocks.retryPersonalGoal.mockResolvedValue({ status: 'active' })
    mocks.advancePersonalGoal.mockResolvedValue({ status: 'completed' })
    mocks.updatePersonalGoalStatus.mockResolvedValue({ status: 'active' })
    mocks.acceptScheduleBlock.mockResolvedValue({ ok: true, task: { id: 'task-block' }, reused: false })
    mocks.convertInboxItemToTask.mockResolvedValue({ item: {}, task: { id: 'task-inbox' }, reused: false })
    mocks.runInboxPatrolForAgent.mockResolvedValue({
      dateKey: TODAY,
      scanned: 1,
      triaged: 1,
      pendingConfirm: [{ itemId: 'inbox-1' }],
      pushed: true,
    })
    mocks.reviewPersonalCandidate.mockResolvedValue({
      ok: true,
      action: 'accept',
      evaluationCaseId: 'case-1',
      datasetVersion: 2,
      advanced: true,
    })
    mocks.recordPersonalOutcome.mockResolvedValue({ id: 'candidate-1' })
    mocks.rollbackInboxPatrolPolicy.mockResolvedValue({
      version: 4,
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    mockInsights()
  })

  it('suggests delivering today plan when it has not been delivered', async () => {
    mockInsights({ delivered: false })

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.agentId).toBe('agent-1')
    expect(plan.generatedAt).toBe(now.toISOString())
    expect(plan.actions).toEqual([
      expect.objectContaining({
        kind: 'daily_plan',
        priority: 'high',
        method: 'POST',
        endpoint: '/api/agents/agent-1/personal/daily-plan',
      }),
    ])
    expect(mocks.loadDailyPlanConfig).toHaveBeenCalledWith('user-1')
    expect(mocks.buildPersonalInsights).toHaveBeenCalledWith('agent-1', { now, windowDays: 14 })
  })

  it('skips the daily plan action when already delivered or disabled', async () => {
    mockInsights({ delivered: false })
    mocks.loadDailyPlanConfig.mockResolvedValue(dailyConfig({ enabled: false }))

    const disabled = await buildPersonalActions('agent-1', { now })
    expect(disabled.actions.some((action) => action.kind === 'daily_plan')).toBe(false)

    mocks.loadDailyPlanConfig.mockResolvedValue(dailyConfig())
    mockInsights({ delivered: true })
    const delivered = await buildPersonalActions('agent-1', { now })
    expect(delivered.actions.some((action) => action.kind === 'daily_plan')).toBe(false)
  })

  it('suggests lowering daily plan density when weekly completion rate is at risk', async () => {
    mockInsights({ riskLevel: 'risk', message: '本周完成率下降明显' })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'daily_plan_density')

    expect(action).toEqual(expect.objectContaining({
      priority: 'high',
      method: 'PUT',
      endpoint: '/api/agents/agent-1/personal/daily-plan/prefs',
    }))
    expect(action?.body).toEqual(dailyConfig({ density: 'concise', focusMinutes: 40 }))
  })

  it('does not suggest density changes when already at the floor', async () => {
    mockInsights({ riskLevel: 'risk', message: '本周完成率下降明显' })
    mocks.loadDailyPlanConfig.mockResolvedValue(dailyConfig({ density: 'concise', focusMinutes: 20 }))

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions.some((action) => action.kind === 'daily_plan_density')).toBe(false)
  })

  it('suggests preference-evidence plan adjustments with confidence and signal ids', async () => {
    mockInsights({
      preferenceMemory: preferenceMemory([
        { id: 'density:concise', suggestion: { density: 'concise' } },
      ]),
      preferenceReplay: replayReport('density'),
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'daily_plan_preference')

    expect(action).toEqual(expect.objectContaining({
      id: 'daily-plan-preference:concise:50',
      key: 'daily_plan_preference:concise:50',
      priority: 'medium',
      method: 'PUT',
      endpoint: '/api/agents/agent-1/personal/daily-plan/prefs',
    }))
    expect(action?.detail).toContain('最近「精简」计划完成率 100%')
    expect(action?.detail).toContain('离线回放：离线回放 10 个判定日')
    expect(action?.body).toEqual({
      ...dailyConfig(),
      density: 'concise',
      focusMinutes: 50,
      preferenceSignalIds: ['density:concise'],
      planConfidence: 69,
      replay: [expect.objectContaining({
        kind: 'density',
        verdict: 'promising',
        recommendation: 'suggest',
        uplift: 20,
        lowerBound: 6,
        upperBound: 34,
        judgedDays: 10,
        confidence: 82,
      })],
    })
  })

  it('suppresses preference adjustments when offline replay recommends holding', async () => {
    mockInsights({
      preferenceMemory: preferenceMemory([
        { id: 'density:concise', suggestion: { density: 'concise' } },
      ]),
      preferenceReplay: replayReport('density', {
        verdict: 'not_beneficial',
        reasonCode: 'negative_uplift',
        recommendation: 'hold',
        uplift: -29,
        lowerBound: -40,
        upperBound: -18,
        confidence: 87,
        statement: '离线回放 10 个判定日：按「精简」估计完成率 53%，实际 82%，未显示收益，暂不建议自动调整',
      }),
    })

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions.some((action) => action.kind === 'daily_plan_preference')).toBe(false)
  })

  it('ignores low-confidence or non-positive preference signals', async () => {
    mockInsights({
      preferenceMemory: preferenceMemory([
        { id: 'density:concise', suggestion: { density: 'concise' }, confidence: 59 },
        { id: 'focus:25', kind: 'plan_focus', suggestion: { focusMinutes: 25 }, status: 'mixed' },
      ]),
    })

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions.some((action) => action.kind === 'daily_plan_preference')).toBe(false)
  })

  it('lets weekly risk density reduction win over preference evidence', async () => {
    mockInsights({
      riskLevel: 'risk',
      message: '本周完成率下降明显',
      preferenceMemory: preferenceMemory([
        { id: 'density:concise', suggestion: { density: 'concise' } },
      ]),
    })

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions.some((action) => action.kind === 'daily_plan_density')).toBe(true)
    expect(plan.actions.some((action) => action.kind === 'daily_plan_preference')).toBe(false)
  })

  it('derives retry, confirm, and advance actions while skipping running goals', async () => {
    mocks.goalFindMany.mockResolvedValue([
      goal({
        id: 'goal-failed',
        title: '发布准备',
        priority: 'high',
        steps: [{ id: 'step-failed', title: '检查依赖', status: 'failed' }],
      }),
      goal({
        id: 'goal-waiting',
        title: '整理知识库',
        status: 'waiting_user',
        autonomyLevel: 'suggest',
        priority: 'medium',
        steps: [{ id: 'step-waiting', title: '盘点资料', status: 'pending' }],
      }),
      goal({
        id: 'goal-ready',
        title: '季度规划',
        priority: 'urgent',
        steps: [{ id: 'step-ready', title: '收集输入', status: 'pending' }],
      }),
      goal({
        id: 'goal-running',
        title: '正在执行',
        steps: [{ id: 'step-running', title: '跑测试', status: 'running' }],
      }),
    ])

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        kind: 'goal_retry',
        priority: 'high',
        method: 'POST',
        endpoint: '/api/agents/agent-1/personal/goals/goal-failed/retry',
        body: { stepId: 'step-failed' },
      }),
      expect.objectContaining({
        kind: 'goal_confirm',
        method: 'PATCH',
        endpoint: '/api/agents/agent-1/personal/goals/goal-waiting',
        body: { status: 'active' },
      }),
      expect.objectContaining({
        kind: 'goal_advance',
        priority: 'urgent',
        method: 'POST',
        endpoint: '/api/agents/agent-1/personal/goals/goal-ready/advance',
      }),
    ]))
    expect(plan.actions.some((action) => action.id.includes('goal-running'))).toBe(false)
    expect(plan.actions.find((action) => action.kind === 'goal_advance')?.priority).toBe('urgent')
    expect(plan.actions.findIndex((action) => action.kind === 'goal_advance'))
      .toBeLessThan(plan.actions.findIndex((action) => action.kind === 'goal_retry'))
  })

  it('suppresses goal advancement when the offline goal replay blocks it', async () => {
    mocks.goalFindMany.mockResolvedValue([goal()])
    mockInsights({ goalReplay: goalReplayReport() })

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions.some((action) => action.kind === 'goal_advance')).toBe(false)
  })

  it('keeps goal advancement with a replay note when evidence supports it', async () => {
    mocks.goalFindMany.mockResolvedValue([goal()])
    mockInsights({
      goalReplay: goalReplayReport({
        verdict: 'promising',
        reasonCode: 'positive_uplift',
        recommendation: 'suggest',
        gate: 'allow',
        gateReasonCode: 'evidence_ok',
        suppressed: false,
        uplift: 21,
        lowerBound: 5,
        upperBound: 37,
        confidence: 81,
        statement: '目标执行回放 10 次（覆盖 83%）：自动推进实际成功率 78%，按证据门控估计 57%，提升 +21 个百分点（95% 区间 +5..+37），建议继续自动推进',
      }),
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'goal_advance')

    expect(action).toBeDefined()
    expect(action?.detail).toContain('离线回放：目标执行回放 10 次')
  })

  it('accepts the highest priority upcoming focus suggestion', async () => {
    mocks.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      timezone: 'UTC',
      blocks: [
        block({
          startAt: new Date(now.getTime() - 3_600_000).toISOString(),
          endAt: new Date(now.getTime() - 600_000).toISOString(),
          priority: 'urgent',
          goalId: 'past',
          stepId: 'past-step',
        }),
        block({
          startAt: '2026-12-31T09:00:00.000Z',
          endAt: '2026-12-31T09:50:00.000Z',
          priority: 'low',
          goalId: 'goal-low',
          stepId: 'step-low',
        }),
        block({
          startAt: '2026-12-31T11:00:00.000Z',
          endAt: '2026-12-31T11:50:00.000Z',
          priority: 'high',
          goalId: 'goal-high',
          stepId: 'step-high',
        }),
        block({ kind: 'busy', suggestion: false, priority: 'urgent', goalId: 'busy', stepId: 'busy-step' }),
      ],
      unscheduled: [],
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'schedule_accept')

    expect(action).toEqual(expect.objectContaining({
      priority: 'high',
      method: 'POST',
      endpoint: '/api/agents/agent-1/personal/schedule/accept',
      body: {
        goalId: 'goal-high',
        stepId: 'step-high',
        startAt: '2026-12-31T11:00:00.000Z',
        endAt: '2026-12-31T11:50:00.000Z',
      },
    }))
  })

  it('suggests converting the top urgent inbox item into a task', async () => {
    mocks.inboxFindFirst.mockResolvedValue({
      id: 'inbox-urgent',
      title: '客户投诉需要今天回复',
      priority: 'urgent',
    })

    const plan = await buildPersonalActions('agent-1', { now })

    expect(mocks.inboxFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        agentId: 'agent-1',
        status: { in: ['unread', 'reading'] },
        priority: { in: ['urgent', 'high'] },
      }),
    }))
    expect(plan.actions.find((action) => action.kind === 'inbox_convert')).toEqual(
      expect.objectContaining({
        priority: 'urgent',
        method: 'POST',
        endpoint: '/api/agents/agent-1/personal/inbox/inbox-urgent/convert',
      })
    )
  })

  it('suggests and executes retrying an undelivered patrol digest', async () => {
    mockInsights()
    mocks.buildPersonalInsights.mockImplementation(async () => {
      return {
        dailyPlan: {
          trend: [{
            dateKey: TODAY,
            delivered: true,
            outcome: 'pending',
            density: 'standard',
            focusMinutes: 50,
            adaptationReason: '',
          }],
        },
        weekly: { riskLevel: 'none', message: '' },
        patrol: {
          runs: 1,
          scanned: 2,
          triaged: 1,
          autoApplied: 0,
          pendingConfirm: 1,
          applyCandidates: 0,
          waiting: 1,
          autoApplyRate: 0,
          lastRunAt: now.toISOString(),
          deliveryPending: 1,
          byAction: {
            archive: { applied: 0, waiting: 0, adoptionRate: 0 },
            task: { applied: 0, waiting: 1, adoptionRate: 0 },
          },
          bySource: [],
          recommendation: patrolRecommendation({
            reasonCode: 'balanced',
            confidence: 20,
          }),
        },
      }
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_run')
    expect(action).toEqual(expect.objectContaining({
      priority: 'high',
      method: 'POST',
      endpoint: '/api/agents/agent-1/personal/inbox/patrol',
    }))

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'patrol_run',
      result: {
        dateKey: TODAY,
        scanned: 1,
        triaged: 1,
        pendingConfirm: 1,
        pushed: true,
      },
    })
    expect(mocks.runInboxPatrolForAgent).toHaveBeenCalledWith('agent-1', { now })
  })

  it('degrades when schedule planning fails and keeps other actions', async () => {
    mockInsights({ delivered: false })
    mocks.buildPersonalSchedule.mockRejectedValue(new Error('schedule down'))

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions.some((action) => action.kind === 'daily_plan')).toBe(true)
    expect(plan.actions.some((action) => action.kind === 'schedule_accept')).toBe(false)
  })

  it('suggests and adopts a data-driven patrol policy threshold', async () => {
    mockInsights()
    mocks.buildPersonalInsights.mockImplementation(async () => {
      return {
        dailyPlan: {
          trend: [{
            dateKey: TODAY,
            delivered: true,
            outcome: 'pending',
            density: 'standard',
            focusMinutes: 50,
            adaptationReason: '',
          }],
        },
        weekly: { riskLevel: 'none', message: '' },
        patrol: {
          runs: 3,
          scanned: 8,
          triaged: 5,
          autoApplied: 1,
          pendingConfirm: 3,
          applyCandidates: 4,
          waiting: 3,
          autoApplyRate: 25,
          lastRunAt: now.toISOString(),
          deliveryPending: 0,
          byAction: {
            archive: { applied: 1, waiting: 2, adoptionRate: 33 },
            task: { applied: 0, waiting: 1, adoptionRate: 0 },
          },
          bySource: [],
          recommendation: patrolRecommendation({
            minPriority: 'medium',
            reasonCode: 'coverage_gap',
            confidence: 75,
            currentMinPriority: 'high',
            autoArchive: false,
            autoTask: true,
            archive: {
              minPriority: 'medium',
              currentMinPriority: 'high',
              reasonCode: 'coverage_gap',
              confidence: 60,
            },
            task: {
              minPriority: 'high',
              currentMinPriority: 'high',
              reasonCode: 'balanced',
              confidence: 50,
            },
            sources: [{
              source: 'email',
              applied: 1,
              waiting: 6,
              minPriority: 'medium',
              currentMinPriority: 'high',
              reasonCode: 'coverage_gap',
              confidence: 30,
            }],
            sourceMinPriority: [{ source: 'email', minPriority: 'medium' }],
          }),
        },
      }
    })
    mocks.getInboxPatrolPolicy.mockResolvedValue({
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 10,
    })
    mocks.saveInboxPatrolPolicy.mockImplementation(async (_agentId, policy) => policy)

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_policy')
    expect(action).toEqual(expect.objectContaining({
      priority: 'medium',
      method: 'PUT',
      endpoint: '/api/agents/agent-1/personal/inbox/patrol/policy',
      body: {
        minPriority: 'medium',
        autoArchive: false,
        autoTask: true,
        archiveMinPriority: 'medium',
        taskMinPriority: 'high',
        sourceMinPriority: { email: 'medium' },
      reasonCode: 'coverage_gap',
      confidence: 75,
      },
    }))

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'patrol_policy',
      result: {
        enabled: true,
        minPriority: 'medium',
        autoArchive: false,
        autoTask: true,
        archiveMinPriority: 'medium',
        taskMinPriority: 'high',
        sourceMinPriority: { email: 'medium' },
      },
    })
    expect(mocks.saveInboxPatrolPolicy).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      enabled: true,
      minPriority: 'medium',
      autoArchive: false,
      autoTask: true,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: { email: 'medium' },
      maxPerRun: 10,
    }), expect.objectContaining({ actor: 'personal_action' }))
  })

  it('suggests and starts a reproducible patrol policy experiment', async () => {
    const base = mockInsights()
    const recommendation = patrolRecommendation({
      minPriority: 'medium',
      reasonCode: 'coverage_gap',
      confidence: 75,
      currentMinPriority: 'high',
      archive: {
        minPriority: 'medium',
        currentMinPriority: 'high',
        reasonCode: 'coverage_gap',
        confidence: 60,
      },
      task: {
        minPriority: 'high',
        currentMinPriority: 'high',
        reasonCode: 'balanced',
        confidence: 50,
      },
      sourceMinPriority: [{ source: 'email', minPriority: 'medium' }],
    })
    mocks.buildPersonalInsights.mockResolvedValue({
      ...base,
      patrol: {
        ...base.patrol,
        runs: 3,
        policyVersion: 2,
        recommendation,
      },
    })
    const currentPolicy = {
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
    mocks.getInboxPatrolPolicy.mockResolvedValue(currentPolicy)
    mocks.startInboxPatrolExperimentSeries.mockImplementation(async (
      _agentId: string,
      candidatePolicies: Array<Record<string, unknown>>
    ) => {
      const candidates = candidatePolicies.map((policy, index) => ({
        id: `candidate-${index + 1}`,
        policy,
        fingerprint: `fingerprint-${index + 1}`,
      }))
      return {
        ok: true,
        experiment: {
          id: 'exp-1',
          status: 'running',
          startedAt: now.toISOString(),
          maxDurationDays: 21,
          controlVersion: 2,
          controlPolicy: currentPolicy,
          candidatePolicy: candidates[0].policy,
          candidateFingerprint: candidates[0].fingerprint,
          candidates,
        },
      }
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_experiment_start')

    expect(action).toEqual(expect.objectContaining({
      priority: 'medium',
      method: 'POST',
      endpoint: '/api/agents/agent-1/personal/inbox/patrol/experiment',
      target: {},
    }))
    expect(action?.body).toEqual(expect.objectContaining({
      action: 'start',
      mode: 'series',
      reasonCode: 'coverage_gap',
      confidence: 75,
      policyPatch: expect.objectContaining({
        minPriority: 'medium',
        archiveMinPriority: 'medium',
        sourceMinPriority: { email: 'medium' },
      }),
    }))

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'patrol_experiment_start',
      result: {
        experimentId: 'exp-1',
        status: 'running',
        controlVersion: 2,
        maxDurationDays: 21,
        candidateCount: 2,
        candidatePolicy: expect.objectContaining({
          minPriority: 'medium',
          enabled: true,
          maxPerRun: 5,
          sourceMinPriority: { email: 'medium' },
        }),
      },
    })
    expect(mocks.startInboxPatrolExperiment).not.toHaveBeenCalled()
    expect(mocks.startInboxPatrolExperimentSeries).toHaveBeenCalledWith(
      'agent-1',
      [
        expect.objectContaining({
          minPriority: 'medium',
          archiveMinPriority: 'medium',
          taskMinPriority: 'high',
          sourceMinPriority: { email: 'medium' },
        }),
        expect.objectContaining({
          minPriority: 'medium',
          archiveMinPriority: 'medium',
          taskMinPriority: 'medium',
          sourceMinPriority: {},
        }),
      ],
      { now }
    )
  })

  it('suggests and adopts a winning patrol experiment', async () => {
    const base = mockInsights()
    const active = {
      experiment: {
        id: 'exp-adopt',
        status: 'running',
        startedAt: '2026-12-20T09:00:00.000Z',
        controlVersion: 2,
        candidateFingerprint: 'fingerprint',
      },
      evaluation: {
        experimentId: 'exp-adopt',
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
        controlMetrics: {
          arm: 'control',
          runs: 4,
          scanned: 40,
          triaged: 0,
          autoApplied: 20,
          manualApplied: 0,
          waiting: 20,
          failed: 0,
          adoptionRate: 50,
        },
        candidateMetrics: {
          arm: 'candidate',
          runs: 4,
          scanned: 40,
          triaged: 0,
          autoApplied: 36,
          manualApplied: 0,
          waiting: 4,
          failed: 0,
          adoptionRate: 90,
        },
      },
    }
    mocks.buildPersonalInsights.mockResolvedValue({
      ...base,
      patrol: {
        ...base.patrol,
        runs: 8,
        policyVersion: 2,
        experiment: { active, history: [active] },
      },
    })
    const adoptedExperiment = {
      ...active.experiment,
      status: 'adopted',
      adoptedVersion: 3,
      decidedAt: now.toISOString(),
      decisionReasonCode: 'quality_gain',
    }
    mocks.adoptInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: adoptedExperiment,
      policy: { version: 3, enabled: true, minPriority: 'medium' },
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_experiment_adopt')

    expect(plan.actions.some((item) => item.kind === 'patrol_policy')).toBe(false)
    expect(action).toEqual(expect.objectContaining({
      priority: 'high',
      method: 'POST',
      endpoint: '/api/agents/agent-1/personal/inbox/patrol/experiment',
      body: { action: 'adopt', experimentId: 'exp-adopt' },
      target: { experimentId: 'exp-adopt' },
    }))

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'patrol_experiment_adopt',
      result: {
        experimentId: 'exp-adopt',
        policyVersion: 3,
        adoptedVersion: 3,
        qualityDelta: 40,
        adoptionDelta: 40,
      },
    })
    expect(mocks.adoptInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      'exp-adopt',
      {
        reasonCode: 'quality_gain',
        confidence: 95,
        now,
        evaluation: active.evaluation,
      }
    )
  })

  it('adopts the recommended candidate from a patrol series', async () => {
    const base = mockInsights()
    const active = {
      experiment: {
        id: 'exp-series-adopt',
        status: 'running',
        startedAt: '2026-12-20T09:00:00.000Z',
        controlVersion: 2,
        candidateFingerprint: 'candidate-1',
        candidates: [
          { id: 'candidate-1', policy: { minPriority: 'medium' }, fingerprint: 'candidate-1' },
          { id: 'candidate-2', policy: { minPriority: 'low' }, fingerprint: 'candidate-2' },
        ],
      },
      evaluation: {
        experimentId: 'exp-series-adopt',
        status: 'improving',
        decision: 'adopt',
        reasonCode: 'early_convergence',
        confidence: 90,
        controlAdoptionRate: 50,
        candidateAdoptionRate: 90,
        controlQualityScore: 50,
        candidateQualityScore: 90,
        adoptionDelta: 40,
        qualityDelta: 40,
        series: {
          action: 'promote',
          selectedCandidateId: 'candidate-2',
          recommendedCandidateId: 'candidate-2',
          currentCandidateId: 'candidate-1',
          earlyConverged: true,
          exploredCandidates: 1,
          totalCandidates: 2,
          controlQualityScore: 50,
          candidates: [],
        },
      },
    }
    mocks.buildPersonalInsights.mockResolvedValue({
      ...base,
      patrol: {
        ...base.patrol,
        runs: 8,
        policyVersion: 2,
        experiment: { active, history: [active] },
      },
    })
    mocks.adoptInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: {
        ...active.experiment,
        status: 'adopted',
        adoptedVersion: 3,
        adoptedCandidateId: 'candidate-2',
      },
      policy: { version: 3, minPriority: 'low' },
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_experiment_adopt')
    expect(action?.body).toEqual(expect.objectContaining({
      action: 'adopt',
      experimentId: 'exp-series-adopt',
      candidateId: 'candidate-2',
    }))

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual(expect.objectContaining({
      ok: true,
      kind: 'patrol_experiment_adopt',
      result: expect.objectContaining({
        experimentId: 'exp-series-adopt',
        adoptedVersion: 3,
        candidateId: 'candidate-2',
      }),
    }))
    expect(mocks.adoptInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      'exp-series-adopt',
      expect.objectContaining({
        candidateId: 'candidate-2',
        reasonCode: 'early_convergence',
      })
    )
  })

  it('suggests and discards a regressed patrol experiment', async () => {
    const base = mockInsights()
    const active = {
      experiment: {
        id: 'exp-discard',
        status: 'running',
        startedAt: '2026-12-20T09:00:00.000Z',
        controlVersion: 2,
        candidateFingerprint: 'fingerprint',
      },
      evaluation: {
        experimentId: 'exp-discard',
        status: 'regressed',
        decision: 'discard',
        reasonCode: 'quality_regression',
        confidence: 85,
        controlAdoptionRate: 60,
        candidateAdoptionRate: 80,
        controlQualityScore: 60,
        candidateQualityScore: 30,
        adoptionDelta: 20,
        qualityDelta: -30,
        controlMetrics: {
          arm: 'control', runs: 4, scanned: 40, triaged: 0, autoApplied: 24,
          manualApplied: 0, waiting: 16, failed: 0, adoptionRate: 60,
        },
        candidateMetrics: {
          arm: 'candidate', runs: 4, scanned: 40, triaged: 0, autoApplied: 32,
          manualApplied: 20, waiting: 8, failed: 0, adoptionRate: 80,
        },
      },
    }
    mocks.buildPersonalInsights.mockResolvedValue({
      ...base,
      patrol: {
        ...base.patrol,
        runs: 8,
        policyVersion: 2,
        experiment: { active, history: [active] },
      },
    })
    mocks.discardInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: {
        ...active.experiment,
        status: 'discarded',
        decidedAt: now.toISOString(),
        decisionReasonCode: 'quality_regression',
      },
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_experiment_discard')

    expect(action).toEqual(expect.objectContaining({
      priority: 'medium',
      body: { action: 'discard', experimentId: 'exp-discard' },
      target: { experimentId: 'exp-discard' },
    }))
    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'patrol_experiment_discard',
      result: {
        experimentId: 'exp-discard',
        status: 'discarded',
        controlVersion: 2,
      },
    })
  })

  it('suggests and discards an expired patrol experiment', async () => {
    const base = mockInsights()
    const active = {
      experiment: {
        id: 'exp-expired',
        status: 'running',
        startedAt: '2026-12-01T09:00:00.000Z',
        maxDurationDays: 21,
        controlVersion: 2,
        candidateFingerprint: 'fingerprint',
      },
      evaluation: {
        experimentId: 'exp-expired',
        status: 'stable',
        decision: 'discard',
        reasonCode: 'max_duration_reached',
        confidence: 65,
        elapsedDays: 21,
        maxDurationDays: 21,
        remainingDays: 0,
        expired: true,
        controlAdoptionRate: 50,
        candidateAdoptionRate: 50,
        controlQualityScore: 50,
        candidateQualityScore: 50,
        adoptionDelta: 0,
        qualityDelta: 0,
        controlMetrics: {
          arm: 'control', runs: 4, scanned: 40, triaged: 0, autoApplied: 20,
          manualApplied: 0, waiting: 20, failed: 0, adoptionRate: 50,
        },
        candidateMetrics: {
          arm: 'candidate', runs: 4, scanned: 40, triaged: 0, autoApplied: 20,
          manualApplied: 0, waiting: 20, failed: 0, adoptionRate: 50,
        },
      },
    }
    mocks.buildPersonalInsights.mockResolvedValue({
      ...base,
      patrol: {
        ...base.patrol,
        runs: 8,
        policyVersion: 2,
        experiment: { active, history: [active] },
      },
    })
    mocks.discardInboxPatrolExperiment.mockResolvedValue({
      ok: true,
      experiment: {
        ...active.experiment,
        status: 'discarded',
        decidedAt: now.toISOString(),
        decisionReasonCode: 'max_duration_reached',
        decisionConfidence: 65,
      },
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_experiment_discard')

    expect(action).toEqual(expect.objectContaining({
      title: '到期停止巡检策略 A/B 实验',
      priority: 'medium',
      body: { action: 'discard', experimentId: 'exp-expired' },
      target: { experimentId: 'exp-expired' },
    }))
    expect(action?.detail).toContain('最长运行期限')
    expect(plan.actions.some((item) => item.kind === 'patrol_policy')).toBe(false)

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'patrol_experiment_discard',
      result: {
        experimentId: 'exp-expired',
        status: 'discarded',
        controlVersion: 2,
      },
    })
    expect(mocks.discardInboxPatrolExperiment).toHaveBeenCalledWith(
      'agent-1',
      'exp-expired',
      expect.objectContaining({
        reasonCode: 'max_duration_reached',
        confidence: 65,
        now,
      })
    )
  })

  it('suggests and executes a patrol policy rollback after adoption regression', async () => {
    const base = mockInsights()
    mocks.buildPersonalInsights.mockResolvedValue({
      ...base,
      patrol: {
        ...base.patrol,
        runs: 4,
        policyVersion: 3,
        policyHistory: [
          {
            version: 3,
            capturedAt: '2026-12-29T08:00:00.000Z',
            actor: 'personal_action',
            previous: { version: 2 },
            policy: { version: 3 },
          },
          {
            version: 2,
            capturedAt: '2026-12-28T08:00:00.000Z',
            actor: 'manual',
            previous: { version: 1 },
            policy: { version: 2 },
          },
        ],
        policyEffect: {
          status: 'regressed',
          reasonCode: 'adoption_regression',
          confidence: 80,
          currentVersion: 3,
          baselineVersion: 2,
          currentAdoptionRate: 20,
          baselineAdoptionRate: 70,
          delta: -50,
          rollbackVersion: 2,
          metrics: [],
        },
      },
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'patrol_policy_rollback')

    expect(action).toEqual(expect.objectContaining({
      priority: 'high',
      method: 'PUT',
      endpoint: '/api/agents/agent-1/personal/inbox/patrol/policy',
      body: { rollbackFromVersion: 2 },
      target: { policyVersion: 2 },
    }))
    expect(plan.actions.some((item) => item.kind === 'patrol_policy')).toBe(false)

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'patrol_policy_rollback',
      result: {
        policyVersion: 4,
        rolledBackFromVersion: 2,
        enabled: true,
        minPriority: 'high',
      },
    })
    expect(mocks.rollbackInboxPatrolPolicy).toHaveBeenCalledWith('agent-1', 2)
  })

  it('suggests and accepts a pending RSI evaluation candidate', async () => {
    mocks.candidateFindFirst.mockResolvedValue({
      id: 'cand-9',
      category: 'personal_patrol_apply',
      inputSummary: '巡检应用样本',
    })

    const plan = await buildPersonalActions('agent-1', { now })
    const action = plan.actions.find((item) => item.kind === 'candidate_accept')

    expect(mocks.candidateFindFirst).toHaveBeenCalledWith({
      where: { agentId: 'agent-1', status: 'pending' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, category: true, inputSummary: true },
    })
    expect(action).toEqual(expect.objectContaining({
      priority: 'medium',
      method: 'POST',
      endpoint: '/api/agents/agent-1/personal/insights/candidates/cand-9',
      body: { action: 'accept' },
      target: { candidateId: 'cand-9' },
    }))

    const outcome = await executePersonalAction('agent-1', action!.id, { now })
    expect(outcome).toEqual({
      ok: true,
      actionId: action!.id,
      kind: 'candidate_accept',
      result: {
        candidateId: 'cand-9',
        evaluationCaseId: 'case-1',
        datasetVersion: 2,
        advanced: true,
      },
    })
    expect(mocks.reviewPersonalCandidate).toHaveBeenCalledWith({
      agentId: 'agent-1',
      candidateId: 'cand-9',
      action: 'accept',
      actor: 'personal-action',
    })
  })

  it('orders actions by priority and caps the list at six', async () => {
    mockInsights({ delivered: false })
    mocks.inboxFindFirst.mockResolvedValue({ id: 'inbox-1', title: '紧急', priority: 'urgent' })
    mocks.goalFindMany.mockResolvedValue(
      ['low', 'medium', 'high', 'urgent', 'low', 'medium', 'high'].map((priority, index) => goal({
        id: `goal-${index}`,
        title: `目标 ${index}`,
        priority,
        steps: [{ id: `step-${index}`, title: `步骤 ${index}`, status: 'pending' }],
      }))
    )

    const plan = await buildPersonalActions('agent-1', { now })
    const order = { urgent: 0, high: 1, medium: 2, low: 3 }

    expect(plan.actions).toHaveLength(6)
    expect(plan.actions[0].priority).toBe('urgent')
    const ranks = plan.actions.map((action) => order[action.priority])
    expect(ranks).toEqual([...ranks].sort((left, right) => left - right))
    expect(plan.actions.some((action) => action.kind === 'inbox_convert')).toBe(true)
  })

  it('passes stale goal and upcoming schedule metadata into action ranking', async () => {
    mockInsights()
    mocks.goalFindMany.mockResolvedValue([
      goal({
        id: 'goal-due',
        priority: 'high',
        autonomyLevel: 'autonomous',
        nextReviewAt: new Date(now.getTime() - 5 * 60_000),
      }),
    ])
    const startAt = new Date(now.getTime() + 20 * 60_000).toISOString()
    const endAt = new Date(now.getTime() + 70 * 60_000).toISOString()
    mocks.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      timezone: 'UTC',
      blocks: [block({
        goalId: 'goal-sched',
        stepId: 'step-sched',
        startAt,
        endAt,
        priority: 'medium',
      })],
      unscheduled: [],
    })
    const rankSpy = vi.spyOn(await import('@/lib/constraint/moonbit-runtime'), 'rankPersonalActionsWithMoonBit')

    await buildPersonalActions('agent-1', { now })

    expect(rankSpy).toHaveBeenCalledWith(expect.arrayContaining([
      expect.objectContaining({ id: 'goal-advance:goal-due:step-1', staleMinutes: 5, withinHour: false }),
      expect.objectContaining({
        id: `schedule:goal-sched:step-sched:${startAt}`,
        staleMinutes: 0,
        withinHour: true,
      }),
    ]))
  })

  it('hides snoozed actions and reports how many are hidden', async () => {
    mockInsights({ delivered: false })
    mocks.listActiveActionStates.mockResolvedValue([{
      agentId: 'agent-1',
      key: `daily_plan:${TODAY}`,
      snoozedUntil: new Date(now.getTime() + 3_600_000).toISOString(),
      updatedAt: now.toISOString(),
    }])

    const plan = await buildPersonalActions('agent-1', { now })

    expect(mocks.listActiveActionStates).toHaveBeenCalledWith('user-1', 'agent-1', now)
    expect(plan.actions.some((action) => action.kind === 'daily_plan')).toBe(false)
    expect(plan.snoozed).toBe(1)
  })

  it('executes a re-derived daily plan action', async () => {
    mockInsights({ delivered: false })

    const outcome = await executePersonalAction('agent-1', `daily-plan:${TODAY}`, { now })

    expect(outcome).toEqual({
      ok: true,
      actionId: `daily-plan:${TODAY}`,
      kind: 'daily_plan',
      result: { delivered: true },
    })
    expect(mocks.pushDailyPlanForAgent).toHaveBeenCalledWith('agent-1', now, true)
  })

  it('rejects actions that are no longer derived', async () => {
    const outcome = await executePersonalAction('agent-1', 'missing-action', { now })
    expect(outcome).toEqual({
      ok: false,
      reason: 'not_available',
      message: '该建议已失效或处于延后状态',
    })
  })

  it('executes a preference-evidence plan adjustment and records the RSI outcome', async () => {
    mockInsights({
      preferenceMemory: preferenceMemory([
        { id: 'density:concise', suggestion: { density: 'concise' } },
      ]),
      preferenceReplay: replayReport('density'),
    })

    const outcome = await executePersonalAction(
      'agent-1',
      'daily-plan-preference:concise:50',
      { now }
    )

    expect(outcome).toEqual(expect.objectContaining({
      ok: true,
      kind: 'daily_plan_preference',
      result: {
        config: dailyConfig({ density: 'concise', focusMinutes: 50 }),
      },
    }))
    expect(mocks.saveDailyPlanConfig).toHaveBeenCalledWith('user-1', dailyConfig({
      density: 'concise',
      focusMinutes: 50,
    }))
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'agent-1',
      source: 'preference_plan_applied',
      category: 'personal_preference_memory',
      sourceId: `agent-1:${TODAY}:standard:50->concise:50`,
      outcome: expect.objectContaining({
        from: { density: 'standard', focusMinutes: 50 },
        to: { density: 'concise', focusMinutes: 50 },
        signalIds: ['density:concise'],
        planConfidence: 69,
        replay: [expect.objectContaining({
          kind: 'density',
          verdict: 'promising',
          recommendation: 'suggest',
          uplift: 20,
          lowerBound: 6,
        })],
      }),
    }))
  })

  it('executes density, goal, schedule, and inbox actions through domain helpers', async () => {
    mockInsights({ riskLevel: 'risk', message: '完成率下降' })
    mocks.goalFindMany.mockResolvedValue([
      goal({ id: 'goal-ready', steps: [{ id: 'step-ready', title: '下一步', status: 'pending' }] }),
    ])
    mocks.inboxFindFirst.mockResolvedValue({ id: 'inbox-1', title: '紧急', priority: 'urgent' })
    mocks.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      timezone: 'UTC',
      blocks: [block({
        startAt: '2026-12-31T09:00:00.000Z',
        endAt: '2026-12-31T09:50:00.000Z',
        goalId: 'goal-low',
        stepId: 'step-low',
      })],
      unscheduled: [],
    })

    const density = await executePersonalAction('agent-1', `daily-plan-density:${TODAY}`, { now })
    expect(density).toEqual(expect.objectContaining({ ok: true, kind: 'daily_plan_density' }))
    expect(mocks.saveDailyPlanConfig).toHaveBeenCalledWith('user-1', dailyConfig({
      density: 'concise',
      focusMinutes: 40,
    }))

    const advance = await executePersonalAction('agent-1', 'goal-advance:goal-ready:step-ready', { now })
    expect(advance).toEqual(expect.objectContaining({
      ok: true,
      kind: 'goal_advance',
      result: expect.objectContaining({ goalId: 'goal-ready', status: 'completed' }),
    }))
    expect(mocks.advancePersonalGoal).toHaveBeenCalledWith('goal-ready', now)

    const accepted = await executePersonalAction('agent-1', 'schedule:goal-low:step-low:2026-12-31T09:00:00.000Z', { now })
    expect(accepted).toEqual(expect.objectContaining({
      ok: true,
      kind: 'schedule_accept',
      result: { taskId: 'task-block', reused: false },
    }))
    expect(mocks.acceptScheduleBlock).toHaveBeenCalledWith('agent-1', {
      goalId: 'goal-low',
      stepId: 'step-low',
      startAt: '2026-12-31T09:00:00.000Z',
      endAt: '2026-12-31T09:50:00.000Z',
    })

    const converted = await executePersonalAction('agent-1', 'inbox-convert:inbox-1', { now })
    expect(converted).toEqual(expect.objectContaining({
      ok: true,
      kind: 'inbox_convert',
      result: { taskId: 'task-inbox', reused: false },
    }))
  })

  it('reports domain failures from schedule acceptance', async () => {
    mocks.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      timezone: 'UTC',
      blocks: [block()],
      unscheduled: [],
    })
    mocks.acceptScheduleBlock.mockResolvedValue({ ok: false, reason: 'calendar_conflict' })

    const outcome = await executePersonalAction(
      'agent-1',
      'schedule:goal-1:step-1:2026-12-31T09:00:00.000Z',
      { now }
    )

    expect(outcome).toEqual({
      ok: false,
      reason: 'failed',
      message: '该时段已被日历事件占用',
    })
  })
})
