import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxUpsert: vi.fn(),
  inboxFindUnique: vi.fn(),
  inboxFindMany: vi.fn(),
  agentFindMany: vi.fn(),
  buildPersonalBrief: vi.fn(),
  buildPersonalSchedule: vi.fn(),
  isQuietHours: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
  resolveConfig: vi.fn(),
  preferenceMemory: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: {
      upsert: mocks.inboxUpsert,
      findUnique: mocks.inboxFindUnique,
      findMany: mocks.inboxFindMany,
    },
    agent: { findMany: mocks.agentFindMany },
  },
}))
vi.mock('@/lib/personal-agent', () => ({
  buildPersonalBrief: mocks.buildPersonalBrief,
}))
vi.mock('@/lib/personal-schedule', () => ({
  buildPersonalSchedule: mocks.buildPersonalSchedule,
}))
vi.mock('@/lib/personal-quiet-hours', () => ({
  isQuietHours: mocks.isQuietHours,
  resolveAgentQuietHours: mocks.resolveAgentQuietHours,
}))
vi.mock('@/lib/personal-preference-memory', () => ({
  buildPersonalPreferenceMemory: mocks.preferenceMemory,
}))
vi.mock('@/lib/personal-daily-plan-prefs', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/personal-daily-plan-prefs')>()
  return { ...actual, resolveAgentDailyPlanConfig: mocks.resolveConfig }
})

import { pushDailyPlanForAgent, pushDailyPlans } from '@/lib/personal-daily-plan'

function localDate(hour: number, minute = 0) {
  return new Date(2026, 11, 30, hour, minute, 0, 0)
}

function defaultConfig(overrides: Record<string, unknown> = {}) {
  return {
    enabled: true,
    start: '07:30',
    end: '11:00',
    focusMinutes: 50,
    density: 'standard',
    ...overrides,
  }
}

describe('personal daily plan delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.inboxUpsert.mockResolvedValue({ id: 'item-1' })
    mocks.inboxFindUnique.mockResolvedValue(null)
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.resolveConfig.mockResolvedValue(defaultConfig())
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: true,
      start: '22:00',
      end: '07:00',
      timezone: 'UTC',
    })
    mocks.isQuietHours.mockReturnValue(false)
    mocks.buildPersonalBrief.mockResolvedValue({
      windowHours: 24,
      generatedAt: localDate(8).toISOString(),
      counts: {
        activeGoals: 2,
        pendingApprovals: 1,
        overdueTasks: 0,
        urgentInbox: 0,
      },
      nextActions: ['先处理待审批事项', '然后推进知识库'],
      attention: [{ id: 'a-1' }, { id: 'a-2' }],
    })
    mocks.buildPersonalSchedule.mockResolvedValue({
      blocks: [
        { id: 'focus-1', kind: 'focus', title: '盘点资料', minutes: 50 },
        { id: 'busy-1', kind: 'busy', title: '产品评审', minutes: 60 },
      ],
    })
    mocks.preferenceMemory.mockResolvedValue({
      generatedAt: localDate(8).toISOString(),
      windowDays: 30,
      summary: '已从行为与反馈形成 2 条带置信度的偏好信号',
      signals: [
        {
          id: 'density:standard',
          kind: 'plan_density',
          label: '计划密度',
          statement: '最近「标准」计划完成率 75%（3/4）',
          status: 'positive',
          confidence: 69,
          sampleSize: 8,
          supportRate: 75,
          evidence: [],
          needsClarification: false,
          suggestion: { density: 'standard' },
        },
        {
          id: 'focus:50',
          kind: 'plan_focus',
          label: '专注时长',
          statement: '最近 50 分钟专注完成率 75%（3/4）',
          status: 'positive',
          confidence: 69,
          sampleSize: 8,
          supportRate: 75,
          evidence: [],
          needsClarification: false,
          suggestion: { focusMinutes: 50 },
        },
        {
          id: 'patrol:autonomy',
          kind: 'patrol_autonomy',
          label: '巡检自主度',
          statement: '巡检自动应用 3 条，待确认 3 条',
          status: 'mixed',
          confidence: 49,
          sampleSize: 6,
          supportRate: 50,
          evidence: [],
          needsClarification: true,
        },
      ],
      clarifications: [
        {
          id: 'density:standard',
          signalId: 'density:standard',
          question: '是否希望把「标准」设为默认密度？',
          reason: '最近「标准」计划完成率 75%（3/4）（置信度 69%）',
          confidence: 69,
        },
        {
          id: 'patrol:autonomy',
          signalId: 'patrol:autonomy',
          question: '巡检建议的自动应用与待确认比例接近，是否全部先确认？',
          reason: '巡检自动应用 3 条，待确认 3 条（置信度 49%）',
          confidence: 49,
        },
      ],
    })
  })

  it('delivers the morning plan into the inbox with idempotent key', async () => {
    const result = await pushDailyPlanForAgent('agent-1', localDate(8))

    expect(result).toEqual({ delivered: true, itemId: 'item-1' })
    expect(mocks.buildPersonalBrief).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      windowHours: 24,
    }))
    expect(mocks.buildPersonalSchedule).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      days: 1,
      focusMinutes: 50,
    }))
    const call = mocks.inboxUpsert.mock.calls[0][0]
    expect(call.where).toEqual({
      agentId_source_externalId: {
        agentId: 'agent-1',
        source: 'manual',
        externalId: 'daily-plan:2026-12-30',
      },
    })
    expect(call.create).toEqual(expect.objectContaining({
      agentId: 'agent-1',
      source: 'manual',
      externalId: 'daily-plan:2026-12-30',
      kind: 'task',
      title: '今日计划 · 2026-12-30',
      status: 'unread',
      priority: 'high',
    }))
    expect(call.create.summary).toContain('先处理待审批事项')
    expect(call.create.summary).toContain('盘点资料')
    expect(call.create.summary).toContain('关注 2 项')
    expect(JSON.parse(call.create.metadata)).toEqual({
      type: 'daily_plan',
      dateKey: '2026-12-30',
      windowHours: 24,
      windowStart: '07:30',
      windowEnd: '11:00',
      density: 'standard',
      focusMinutes: 50,
      adaptation: {
        applied: false,
        reason: 'balanced',
        doneCount: 0,
        skipCount: 0,
      },
      planConfidence: 69,
      preferenceSignals: [
        {
          id: 'density:standard',
          kind: 'plan_density',
          label: '计划密度',
          status: 'positive',
          confidence: 69,
          sampleSize: 8,
          statement: '最近「标准」计划完成率 75%（3/4）',
        },
        {
          id: 'focus:50',
          kind: 'plan_focus',
          label: '专注时长',
          status: 'positive',
          confidence: 69,
          sampleSize: 8,
          statement: '最近 50 分钟专注完成率 75%（3/4）',
        },
      ],
      clarification: {
        id: 'density:standard',
        signalId: 'density:standard',
        question: '是否希望把「标准」设为默认密度？',
        reason: '最近「标准」计划完成率 75%（3/4）（置信度 69%）',
        confidence: 69,
      },
      preferenceShadow: {
        policyDensity: 'standard',
        policyFocusMinutes: 50,
        diverged: false,
        signalIds: ['density:standard', 'focus:50'],
      },
      focusBlockCount: 1,
      briefAttentionCount: 2,
    })
    const content = JSON.parse(call.create.content)
    expect(content.dateKey).toBe('2026-12-30')
    expect(content.density).toBe('standard')
    expect(content.adaptation.applied).toBe(false)
    expect(content.planConfidence).toBe(69)
    expect(content.preferenceSignals).toHaveLength(2)
    expect(content.clarifications).toEqual([expect.objectContaining({ signalId: 'density:standard' })])
    expect(content.brief).toBeDefined()
    expect(content.schedule).toBeDefined()
  })

  it('skips delivery outside the morning window', async () => {
    const result = await pushDailyPlanForAgent('agent-1', localDate(12))

    expect(result).toEqual({ delivered: false, reason: 'outside_window' })
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('honors a custom delivery window and focus duration', async () => {
    mocks.resolveConfig.mockResolvedValue(defaultConfig({
      start: '12:00',
      end: '14:00',
      focusMinutes: 70,
      density: 'concise',
    }))
    mocks.buildPersonalBrief.mockResolvedValue({
      windowHours: 24,
      generatedAt: localDate(12).toISOString(),
      counts: { activeGoals: 1, pendingApprovals: 0, overdueTasks: 0, urgentInbox: 0 },
      nextActions: ['行动一', '行动二', '行动三'],
      attention: [{ id: 'a-1' }, { id: 'a-2' }, { id: 'a-3' }, { id: 'a-4' }, { id: 'a-5' }],
    })

    const result = await pushDailyPlanForAgent('agent-1', localDate(12, 30))

    expect(result.delivered).toBe(true)
    expect(mocks.buildPersonalSchedule).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      focusMinutes: 70,
    }))
    const create = mocks.inboxUpsert.mock.calls[0][0].create
    const content = JSON.parse(create.content)
    expect(content.density).toBe('concise')
    expect(content.brief.attention).toHaveLength(3)
    expect(content.brief.nextActions).toHaveLength(2)
    expect(JSON.parse(create.metadata).density).toBe('concise')
  })

  it('skips delivery when the user disabled the daily plan', async () => {
    mocks.resolveConfig.mockResolvedValue(defaultConfig({ enabled: false }))

    const result = await pushDailyPlanForAgent('agent-1', localDate(8))

    expect(result).toEqual({ delivered: false, reason: 'disabled' })
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('reduces density and focus time after repeated skip feedback', async () => {
    mocks.resolveConfig.mockResolvedValue(defaultConfig({ density: 'detailed', focusMinutes: 60 }))
    mocks.inboxFindMany.mockResolvedValue([
      { metadata: JSON.stringify({ type: 'daily_plan', dateKey: '2026-12-29', dailyPlanFeedback: { action: 'skip' } }) },
      { metadata: JSON.stringify({ type: 'daily_plan', dateKey: '2026-12-28', dailyPlanFeedback: { action: 'skip' } }) },
      { metadata: JSON.stringify({ type: 'daily_plan', dateKey: '2026-12-27', dailyPlanFeedback: { action: 'done' } }) },
    ])

    const result = await pushDailyPlanForAgent('agent-1', localDate(8))

    expect(result.delivered).toBe(true)
    expect(mocks.buildPersonalSchedule).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      focusMinutes: 50,
    }))
    const create = mocks.inboxUpsert.mock.calls[0][0].create
    expect(JSON.parse(create.metadata)).toEqual(expect.objectContaining({
      density: 'standard',
      adaptation: {
        applied: true,
        reason: 'skip_streak',
        doneCount: 1,
        skipCount: 2,
      },
    }))
    expect(create.summary).toContain('已根据近期反馈降低密度并缩短专注')
    expect(mocks.inboxFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        agentId: 'agent-1',
        externalId: { startsWith: 'daily-plan:' },
        status: { in: ['done', 'archived'] },
      }),
    }))
  })

  it('raises density and focus time after repeated completion feedback', async () => {
    mocks.resolveConfig.mockResolvedValue(defaultConfig({ density: 'concise', focusMinutes: 50 }))
    mocks.inboxFindMany.mockResolvedValue([
      { metadata: JSON.stringify({ type: 'daily_plan', dateKey: '2026-12-29', dailyPlanFeedback: { action: 'done' } }) },
      { metadata: JSON.stringify({ type: 'daily_plan', dateKey: '2026-12-28', dailyPlanFeedback: { action: 'done' } }) },
    ])

    await pushDailyPlanForAgent('agent-1', localDate(8))

    const create = mocks.inboxUpsert.mock.calls[0][0].create
    expect(JSON.parse(create.metadata)).toEqual(expect.objectContaining({
      density: 'standard',
      adaptation: expect.objectContaining({ applied: true, reason: 'done_streak' }),
    }))
    expect(mocks.buildPersonalSchedule).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      focusMinutes: 60,
    }))
  })

  it('respects quiet hours during the morning window', async () => {
    mocks.isQuietHours.mockReturnValue(true)

    const result = await pushDailyPlanForAgent('agent-1', localDate(8))

    expect(result).toEqual({ delivered: false, reason: 'quiet_hours' })
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('allows forced manual delivery outside window and quiet hours', async () => {
    mocks.isQuietHours.mockReturnValue(true)
    mocks.inboxFindUnique.mockResolvedValue({ id: 'item-existing' })

    const result = await pushDailyPlanForAgent('agent-1', localDate(12), true)

    expect(result).toEqual({ delivered: true, itemId: 'item-1' })
    expect(mocks.isQuietHours).not.toHaveBeenCalled()
    expect(mocks.inboxFindUnique).not.toHaveBeenCalled()
    expect(mocks.inboxUpsert).toHaveBeenCalledOnce()
  })

  it('reuses the same externalId for repeated delivery on the same day', async () => {
    mocks.inboxFindUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'item-1' })

    await pushDailyPlanForAgent('agent-1', localDate(8))
    const second = await pushDailyPlanForAgent('agent-1', localDate(10, 30))

    expect(second).toEqual({ delivered: true, itemId: 'item-1', reused: true })
    expect(mocks.inboxUpsert).toHaveBeenCalledOnce()
    const first = mocks.inboxUpsert.mock.calls[0][0]
    const lookup = mocks.inboxFindUnique.mock.calls[1][0]
    expect(lookup.where).toEqual(first.where)
    expect(first.create.externalId).toBe('daily-plan:2026-12-30')
  })

  it('delivers to active personal agents and isolates failures', async () => {
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }, { id: 'agent-2' }])
    mocks.buildPersonalBrief
      .mockResolvedValueOnce({
        windowHours: 24,
        generatedAt: localDate(8).toISOString(),
        counts: { activeGoals: 0, pendingApprovals: 0, overdueTasks: 0, urgentInbox: 0 },
        nextActions: [],
        attention: [],
      })
      .mockRejectedValueOnce(new Error('boom'))
    mocks.buildPersonalSchedule.mockResolvedValue({ blocks: [] })

    const delivered = await pushDailyPlans(localDate(8))

    expect(delivered).toBe(1)
    expect(mocks.agentFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { type: 'personal', status: 'active' },
    }))
    expect(mocks.inboxUpsert.mock.calls[0][0].create.priority).toBe('low')
  })
})
