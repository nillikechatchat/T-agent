import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  goalFindMany: vi.fn(),
  inboxFindFirst: vi.fn(),
  buildPersonalInsights: vi.fn(),
  buildPersonalSchedule: vi.fn(),
  loadDailyPlanConfig: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique },
    personalGoal: { findMany: mocks.goalFindMany },
    personalInboxItem: { findFirst: mocks.inboxFindFirst },
  },
}))
vi.mock('@/lib/personal-insights', () => ({
  buildPersonalInsights: mocks.buildPersonalInsights,
}))
vi.mock('@/lib/personal-schedule', () => ({
  buildPersonalSchedule: mocks.buildPersonalSchedule,
}))
vi.mock('@/lib/personal-daily-plan-prefs', () => ({
  loadDailyPlanConfig: mocks.loadDailyPlanConfig,
}))

import { buildPersonalActions } from '@/lib/personal-actions'

const now = new Date(2026, 11, 30, 9, 0, 0)
const TODAY = '2026-12-30'

function mockInsights(options: {
  delivered?: boolean
  riskLevel?: 'none' | 'watch' | 'risk'
  message?: string
} = {}) {
  mocks.buildPersonalInsights.mockResolvedValue({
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
  })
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

describe('personal next actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.goalFindMany.mockResolvedValue([])
    mocks.inboxFindFirst.mockResolvedValue(null)
    mocks.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      timezone: 'UTC',
      blocks: [],
      unscheduled: [],
    })
    mocks.loadDailyPlanConfig.mockResolvedValue(dailyConfig())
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

  it('degrades when schedule planning fails and keeps other actions', async () => {
    mockInsights({ delivered: false })
    mocks.buildPersonalSchedule.mockRejectedValue(new Error('schedule down'))

    const plan = await buildPersonalActions('agent-1', { now })

    expect(plan.actions.some((action) => action.kind === 'daily_plan')).toBe(true)
    expect(plan.actions.some((action) => action.kind === 'schedule_accept')).toBe(false)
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
})
