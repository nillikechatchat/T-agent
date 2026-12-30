import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  goalFindMany: vi.fn(),
  goalFindFirst: vi.fn(),
  inboxFindMany: vi.fn(),
  taskFindFirst: vi.fn(),
  taskCreate: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
  resolveActiveScheduleMutes: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalGoal: { findMany: mocks.goalFindMany, findFirst: mocks.goalFindFirst },
    personalInboxItem: { findMany: mocks.inboxFindMany },
    task: { findFirst: mocks.taskFindFirst, create: mocks.taskCreate },
  },
}))
vi.mock('@/lib/personal-quiet-hours', () => ({
  isQuietHours: () => false,
  resolveAgentQuietHours: mocks.resolveAgentQuietHours,
}))
vi.mock('@/lib/personal-schedule-mutes', () => ({
  resolveActiveScheduleMutes: mocks.resolveActiveScheduleMutes,
}))

import {
  acceptScheduleBlock,
  buildPersonalSchedule,
  buildScheduleIcal,
} from '@/lib/personal-schedule'

describe('personal schedule planning', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.goalFindMany.mockResolvedValue([
      {
        id: 'goal-1',
        title: '完成个人知识库',
        description: '整理资料',
        priority: 'high',
        deadline: new Date('2026-12-31T00:00:00.000Z'),
        steps: [
          { id: 'step-1', title: '盘点资料', description: '列出已有资料', status: 'pending' },
        ],
      },
    ])
    mocks.inboxFindMany.mockResolvedValue([
      {
        id: 'cal-1',
        source: 'calendar',
        kind: 'event',
        title: '产品评审',
        summary: '季度评审',
        sender: '',
        priority: 'high',
        occurredAt: new Date('2026-12-30T02:00:00.000Z'),
        dueAt: new Date('2026-12-30T03:00:00.000Z'),
      },
    ])
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: 'UTC',
    })
    mocks.resolveActiveScheduleMutes.mockResolvedValue([])
    mocks.goalFindFirst.mockResolvedValue({
      id: 'goal-1',
      agentId: 'agent-1',
      createdBy: 'user-1',
      title: '完成个人知识库',
      description: '整理资料',
      successCriteria: '资料可检索',
      priority: 'high',
      steps: [
        { id: 'step-1', title: '盘点资料', description: '列出已有资料', status: 'pending' },
      ],
    })
    mocks.taskFindFirst.mockResolvedValue(null)
    mocks.taskCreate.mockResolvedValue({ id: 'task-1' })
  })

  it('plans focus blocks around busy calendar events', async () => {
    const plan = await buildPersonalSchedule('agent-1', {
      now: new Date('2026-12-30T00:00:00.000Z'),
      days: 1,
      workStartHour: 9,
      workEndHour: 18,
      focusMinutes: 50,
    })

    expect(mocks.goalFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId: 'agent-1', status: { in: ['active', 'waiting_user'] } },
    }))
    expect(mocks.inboxFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId: 'agent-1', status: { in: ['unread', 'reading'] } },
    }))
    const busy = plan.blocks.find((block) => block.kind === 'busy')
    const focus = plan.blocks.find((block) => block.kind === 'focus')
    expect(busy).toEqual(expect.objectContaining({
      id: 'busy:cal-1',
      title: '产品评审',
      minutes: 60,
      suggestion: false,
    }))
    expect(focus).toEqual(expect.objectContaining({
      kind: 'focus',
      goalId: 'goal-1',
      stepId: 'step-1',
      suggestion: true,
      minutes: 50,
    }))
    expect(new Date(focus!.startAt).getTime()).toBeGreaterThanOrEqual(
      new Date('2026-12-30T09:00:00.000Z').getTime()
    )
    expect(new Date(focus!.startAt).getTime()).toBeLessThan(
      new Date('2026-12-30T18:00:00.000Z').getTime()
    )
    expect(plan.totals).toEqual({
      busyMinutes: 60,
      focusMinutes: 50,
      scheduledItems: 1,
      unscheduledItems: 0,
    })
    expect(plan.notes.join('')).toContain('不会写入外部日历')
  })

  it('leaves items unscheduled when the window has no free block', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      {
        id: 'cal-busy',
        source: 'calendar',
        kind: 'event',
        title: '全天会议',
        summary: '',
        sender: '',
        priority: 'high',
        occurredAt: new Date('2026-12-30T09:00:00.000Z'),
        dueAt: new Date('2026-12-30T18:00:00.000Z'),
      },
    ])

    const plan = await buildPersonalSchedule('agent-1', {
      now: new Date('2026-12-30T00:00:00.000Z'),
      days: 1,
      workStartHour: 9,
      workEndHour: 18,
      focusMinutes: 50,
    })

    expect(plan.blocks.filter((block) => block.kind === 'focus')).toHaveLength(0)
    expect(plan.unscheduled).toEqual([
      expect.objectContaining({ stepId: 'step-1', reason: '未来窗口内没有足够的空闲时间块' }),
    ])
  })

  it('respects quiet hours when planning focus blocks', async () => {
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: true,
      start: '09:00',
      end: '11:00',
      timezone: 'UTC',
    })

    const plan = await buildPersonalSchedule('agent-1', {
      now: new Date('2026-12-30T00:00:00.000Z'),
      days: 1,
      workStartHour: 9,
      workEndHour: 18,
      focusMinutes: 50,
    })

    const focus = plan.blocks.find((block) => block.kind === 'focus')
    expect(focus).toBeDefined()
    expect(new Date(focus!.startAt).getTime()).toBeGreaterThanOrEqual(
      new Date('2026-12-30T11:00:00.000Z').getTime()
    )
  })

  it('sorts focus candidates by priority', async () => {
    mocks.goalFindMany.mockResolvedValue([
      {
        id: 'goal-low',
        title: '整理阅读清单',
        description: '',
        priority: 'low',
        deadline: null,
        steps: [{ id: 'step-low', title: '列出清单', description: '', status: 'pending' }],
      },
      {
        id: 'goal-urgent',
        title: '提交重要材料',
        description: '',
        priority: 'urgent',
        deadline: new Date('2026-12-30T12:00:00.000Z'),
        steps: [{ id: 'step-urgent', title: '撰写材料', description: '', status: 'pending' }],
      },
    ])
    mocks.inboxFindMany.mockResolvedValue([])

    const plan = await buildPersonalSchedule('agent-1', {
      now: new Date('2026-12-30T00:00:00.000Z'),
      days: 1,
      focusMinutes: 50,
    })

    const focusBlocks = plan.blocks.filter((block) => block.kind === 'focus')
    expect(focusBlocks[0]?.goalId).toBe('goal-urgent')
    expect(focusBlocks.map((block) => block.goalId)).toEqual(['goal-urgent', 'goal-low'])
  })

  it('leaves muted steps unscheduled until their mute expires', async () => {
    mocks.resolveActiveScheduleMutes.mockResolvedValue([
      {
        agentId: 'agent-1',
        goalId: 'goal-1',
        stepId: 'step-1',
        until: '2026-12-31T00:00:00.000Z',
      },
    ])
    const plan = await buildPersonalSchedule('agent-1', {
      now: new Date('2026-12-30T00:00:00.000Z'),
      days: 1,
      focusMinutes: 50,
    })

    expect(plan.blocks.filter((block) => block.kind === 'focus')).toHaveLength(0)
    expect(plan.unscheduled).toEqual([
      expect.objectContaining({
        goalId: 'goal-1',
        stepId: 'step-1',
        reason: expect.stringContaining('已静音至'),
      }),
    ])
  })

  it('accepts a focus block as an idempotent pending task', async () => {
    const start = new Date(Date.now() + 86_400_000)
    start.setUTCMinutes(0, 0, 0)
    const end = new Date(start.getTime() + 50 * 60_000)
    mocks.inboxFindMany.mockResolvedValue([])

    const first = await acceptScheduleBlock('agent-1', {
      goalId: 'goal-1',
      stepId: 'step-1',
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    })

    expect(first.ok).toBe(true)
    expect(first.reused).toBe(false)
    expect(mocks.goalFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'goal-1', agentId: 'agent-1' },
    }))
    expect(mocks.taskCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'agent-1',
        title: '[时间块] 盘点资料',
        status: 'pending',
        priority: 'high',
        dueDate: end,
        scheduleEnabled: false,
      }),
    }))
    const taskData = mocks.taskCreate.mock.calls[0][0].data
    expect(taskData.description).toContain('[schedule-block:goal-1:step-1:')
    expect(taskData.prompt).toContain('先请求用户确认')

    mocks.taskFindFirst.mockResolvedValue({ id: 'task-existing' })
    const second = await acceptScheduleBlock('agent-1', {
      goalId: 'goal-1',
      stepId: 'step-1',
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    })
    expect(second).toEqual({ ok: true, task: { id: 'task-existing' }, reused: true })
    expect(mocks.taskCreate).toHaveBeenCalledOnce()
  })

  it('rejects accepting a block that overlaps a calendar event', async () => {
    const start = new Date(Date.now() + 86_400_000)
    start.setUTCMinutes(0, 0, 0)
    const end = new Date(start.getTime() + 50 * 60_000)
    mocks.inboxFindMany.mockResolvedValue([
      {
        occurredAt: new Date(start.getTime() - 10 * 60_000),
        dueAt: new Date(end.getTime() + 10 * 60_000),
      },
    ])

    const result = await acceptScheduleBlock('agent-1', {
      goalId: 'goal-1',
      stepId: 'step-1',
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    })

    expect(result).toEqual({ ok: false, reason: 'calendar_conflict' })
    expect(mocks.taskCreate).not.toHaveBeenCalled()
  })

  it('rejects completed steps and invalid durations', async () => {
    mocks.goalFindFirst.mockResolvedValue({
      id: 'goal-1',
      agentId: 'agent-1',
      steps: [{ id: 'step-1', title: '盘点资料', status: 'completed' }],
    })
    const start = new Date(Date.now() + 86_400_000)
    const end = new Date(start.getTime() + 50 * 60_000)

    const closed = await acceptScheduleBlock('agent-1', {
      goalId: 'goal-1',
      stepId: 'step-1',
      startAt: start.toISOString(),
      endAt: end.toISOString(),
    })
    expect(closed).toEqual({ ok: false, reason: 'closed' })

    const invalid = await acceptScheduleBlock('agent-1', {
      goalId: 'goal-1',
      stepId: 'step-1',
      startAt: start.toISOString(),
      endAt: new Date(start.getTime() + 5 * 60_000).toISOString(),
    })
    expect(invalid).toEqual({ ok: false, reason: 'invalid' })
  })

  it('exports only suggested focus blocks as tentative iCalendar events', async () => {
    const plan = await buildPersonalSchedule('agent-1', {
      now: new Date('2026-12-30T00:00:00.000Z'),
      days: 1,
      focusMinutes: 50,
    })

    const ics = buildScheduleIcal(plan)

    expect(ics).toContain('BEGIN:VCALENDAR\r\n')
    expect(ics).toContain('BEGIN:VEVENT\r\n')
    expect(ics).toContain('SUMMARY:[专注] 盘点资料\r\n')
    expect(ics).toContain('STATUS:TENTATIVE\r\n')
    expect(ics).toContain('END:VCALENDAR\r\n')
    expect(ics).not.toContain('SUMMARY:产品评审')
  })
})
