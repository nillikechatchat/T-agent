import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxUpsert: vi.fn(),
  agentFindMany: vi.fn(),
  buildPersonalBrief: vi.fn(),
  buildPersonalSchedule: vi.fn(),
  isQuietHours: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: { upsert: mocks.inboxUpsert },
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

import { pushDailyPlanForAgent, pushDailyPlans } from '@/lib/personal-daily-plan'

function localDate(hour: number, minute = 0) {
  return new Date(2026, 11, 30, hour, minute, 0, 0)
}

describe('personal daily plan delivery', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.inboxUpsert.mockResolvedValue({ id: 'item-1' })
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
      focusBlockCount: 1,
      briefAttentionCount: 2,
    })
    const content = JSON.parse(call.create.content)
    expect(content.dateKey).toBe('2026-12-30')
    expect(content.brief).toBeDefined()
    expect(content.schedule).toBeDefined()
  })

  it('skips delivery outside the morning window', async () => {
    const result = await pushDailyPlanForAgent('agent-1', localDate(12))

    expect(result).toEqual({ delivered: false, reason: 'outside_window' })
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('respects quiet hours during the morning window', async () => {
    mocks.isQuietHours.mockReturnValue(true)

    const result = await pushDailyPlanForAgent('agent-1', localDate(8))

    expect(result).toEqual({ delivered: false, reason: 'quiet_hours' })
    expect(mocks.inboxUpsert).not.toHaveBeenCalled()
  })

  it('allows forced manual delivery outside window and quiet hours', async () => {
    mocks.isQuietHours.mockReturnValue(true)

    const result = await pushDailyPlanForAgent('agent-1', localDate(12), true)

    expect(result.delivered).toBe(true)
    expect(mocks.isQuietHours).not.toHaveBeenCalled()
    expect(mocks.inboxUpsert).toHaveBeenCalledOnce()
  })

  it('reuses the same externalId for repeated delivery on the same day', async () => {
    await pushDailyPlanForAgent('agent-1', localDate(8))
    await pushDailyPlanForAgent('agent-1', localDate(10, 30))

    const first = mocks.inboxUpsert.mock.calls[0][0]
    const second = mocks.inboxUpsert.mock.calls[1][0]
    expect(second.where).toEqual(first.where)
    expect(second.create.externalId).toBe('daily-plan:2026-12-30')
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
