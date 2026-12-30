import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  upsert: vi.fn(),
  findMany: vi.fn(),
  findFirst: vi.fn(),
  update: vi.fn(),
  updateMany: vi.fn(),
  taskCreate: vi.fn(),
  taskFindUnique: vi.fn(),
  recordPersonalOutcome: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: {
      create: mocks.create,
      upsert: mocks.upsert,
      findMany: mocks.findMany,
      findFirst: mocks.findFirst,
      update: mocks.update,
      updateMany: mocks.updateMany,
    },
    task: {
      create: mocks.taskCreate,
      findUnique: mocks.taskFindUnique,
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
  convertInboxItemToTask,
  listInboxItems,
  updateInboxItem,
  upsertInboxItem,
  wakeSnoozedInboxItems,
} from '@/lib/personal-inbox'

describe('personal inbox', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.create.mockResolvedValue({ id: 'inbox-1' })
    mocks.upsert.mockResolvedValue({ id: 'inbox-1' })
    mocks.findMany.mockResolvedValue([])
    mocks.findFirst.mockResolvedValue({ id: 'inbox-1', agentId: 'personal-1', status: 'unread', priority: 'medium' })
    mocks.update.mockResolvedValue({ id: 'inbox-1', status: 'done' })
    mocks.updateMany.mockResolvedValue({ count: 2 })
    mocks.taskCreate.mockResolvedValue({ id: 'task-1' })
    mocks.taskFindUnique.mockResolvedValue(null)
    mocks.recordPersonalOutcome.mockResolvedValue({ id: 'candidate-1' })
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: '',
    })
  })

  it('creates an inbox event with normalized fields', async () => {
    await upsertInboxItem({
      agentId: 'personal-1',
      source: 'email',
      title: '  项目更新  ',
      summary: '  需要确认  ',
      priority: 'high',
    })

    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        agentId: 'personal-1',
        source: 'email',
        externalId: null,
        title: '项目更新',
        summary: '需要确认',
        priority: 'high',
        kind: 'message',
      }),
    })
  })

  it('upserts by external id for safe connector replay', async () => {
    await upsertInboxItem({
      agentId: 'personal-1',
      source: 'calendar',
      externalId: 'event-1',
      title: '产品评审',
      dueAt: new Date('2026-12-31T10:00:00.000Z'),
    })

    expect(mocks.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        agentId_source_externalId: {
          agentId: 'personal-1',
          source: 'calendar',
          externalId: 'event-1',
        },
      },
      update: expect.objectContaining({ kind: 'event' }),
    }))
  })

  it('lists pending items and isolates by agent', async () => {
    await listInboxItems('personal-1', { limit: 20 })
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        agentId: 'personal-1',
        status: { in: ['unread', 'reading', 'snoozed'] },
      }),
      take: 20,
    }))
  })

  it('marks an item done and clears snooze state', async () => {
    await updateInboxItem('personal-1', 'inbox-1', { status: 'done' })
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: 'inbox-1' },
      data: { status: 'done', snoozedUntil: null },
    })
  })

  it('snoozes an item for a bounded duration', async () => {
    await updateInboxItem('personal-1', 'inbox-1', { status: 'snoozed', snoozeHours: 4 })
    const call = mocks.update.mock.calls[0][0]
    expect(call.data.status).toBe('snoozed')
    expect(call.data.snoozedUntil).toBeInstanceOf(Date)
  })

  it('wakes snoozed items when their timer elapses', async () => {
    mocks.findMany.mockResolvedValue([
      { id: 'inbox-1', agentId: 'personal-1' },
      { id: 'inbox-2', agentId: 'personal-1' },
    ])
    const count = await wakeSnoozedInboxItems(new Date('2026-12-30T10:00:00.000Z'))
    expect(count).toBe(2)
    expect(mocks.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['inbox-1', 'inbox-2'] }, status: 'snoozed' },
      data: { status: 'unread', snoozedUntil: null },
    })
  })

  it('skips waking snoozed items during quiet hours', async () => {
    mocks.findMany.mockResolvedValue([
      { id: 'inbox-1', agentId: 'personal-1' },
    ])
    mocks.resolveAgentQuietHours.mockResolvedValue({
      enabled: true,
      start: '09:00',
      end: '11:00',
      timezone: '',
    })

    const count = await wakeSnoozedInboxItems(new Date(2026, 11, 30, 10, 0))

    expect(count).toBe(0)
    expect(mocks.updateMany).not.toHaveBeenCalled()
  })

  it('converts an inbox event into a task and marks the event done', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'inbox-1',
      agentId: 'personal-1',
      title: '投资人邮件',
      summary: '需要确认 Q4 数据',
      content: '附件见邮件',
      sender: 'investor@example.com',
      url: 'https://example.com/mail',
      source: 'email',
      priority: 'high',
      dueAt: null,
      metadata: '{}',
    })

    const result = await convertInboxItemToTask('personal-1', 'inbox-1')

    expect(mocks.taskCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        agentId: 'personal-1',
        title: '[收件箱] 投资人邮件',
        priority: 'high',
      }),
    }))
    expect(mocks.update).toHaveBeenCalledWith({
      where: { id: 'inbox-1' },
      data: expect.objectContaining({
        status: 'done',
        metadata: JSON.stringify({ convertedTaskId: 'task-1' }),
      }),
    })
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'personal-1',
      source: 'inbox_converted',
      sourceId: 'inbox-1',
      category: 'personal_inbox_email',
    }))
    expect(result?.reused).toBe(false)
  })
})
