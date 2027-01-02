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
  goalFindMany: vi.fn(),
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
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
    personalGoal: {
      findMany: mocks.goalFindMany,
    },
    $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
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
vi.mock('@/lib/llm', () => ({
  chatCompletion: mocks.chatCompletion,
  resolveModel: mocks.resolveModel,
}))

import {
  convertInboxItemToTask,
  listInboxItems,
  updateInboxItem,
  upsertInboxItem,
  applyInboxTriageBatch,
  mergeInboxItems,
  triageInboxBatch,
  triageInboxItem,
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
    mocks.goalFindMany.mockResolvedValue([])
    mocks.resolveModel.mockResolvedValue('test-model')
    mocks.chatCompletion.mockResolvedValue({
      content: '{"summary":"","priority":"medium","actionType":"task","linkedGoalId":"","replyDraft":"","reasons":[]}',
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

  it('drops oversized metadata instead of persisting unbounded JSON', async () => {
    await upsertInboxItem({
      agentId: 'personal-1',
      source: 'manual',
      title: '事件',
      metadata: { note: 'x'.repeat(20_000) },
    })
    expect(mocks.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ metadata: '{}' }),
    })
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

  it('triages an item, validates model output, and stores it in metadata', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'inbox-1',
      agentId: 'personal-1',
      source: 'email',
      kind: 'message',
      title: '投资人更新',
      summary: 'Q4 数据已更新',
      content: '请确认附件中的数据。',
      sender: 'investor@example.com',
      priority: 'medium',
      dueAt: null,
      metadata: '{}',
    })
    mocks.findMany.mockResolvedValue([])
    mocks.goalFindMany.mockResolvedValue([
      { id: 'goal-1', title: '完成投资人材料', progress: 30 },
    ])
    mocks.chatCompletion.mockResolvedValue({
      content: JSON.stringify({
        summary: '需要确认 Q4 数据后回复投资人',
        priority: 'high',
        actionType: 'reply',
        linkedGoalId: 'goal-1',
        replyDraft: '收到，我会尽快确认数据。',
        reasons: ['包含数据确认请求'],
      }),
    })

    const result = await triageInboxItem('personal-1', 'inbox-1')

    expect(result?.triage).toEqual(expect.objectContaining({
      summary: '需要确认 Q4 数据后回复投资人',
      priority: 'high',
      actionType: 'reply',
      linkedGoalId: 'goal-1',
      replyDraft: '收到，我会尽快确认数据。',
    }))
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        metadata: expect.stringContaining('"linkedGoalId":"goal-1"'),
      }),
    }))
  })

  it('marks cross-source near duplicates locally', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'inbox-2',
      agentId: 'personal-1',
      source: 'matrix',
      kind: 'message',
      title: '投资人更新（重复）',
      summary: '',
      content: '',
      sender: 'investor@example.com',
      priority: 'medium',
      dueAt: null,
      metadata: '{}',
    })
    mocks.findMany.mockResolvedValue([
      { id: 'inbox-1', title: '投资人更新', sender: 'investor@example.com' },
    ])

    const result = await triageInboxItem('personal-1', 'inbox-2')

    expect(result?.triage.duplicateOf).toBe('inbox-1')
    expect(result?.triage.actionType).toBe('merge')
  })

  it('rejects unknown model goals and unsafe reply drafts', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'inbox-1',
      agentId: 'personal-1',
      source: 'document',
      kind: 'document',
      title: '项目文档',
      summary: '',
      content: '',
      sender: '',
      priority: 'medium',
      dueAt: null,
      metadata: '{}',
    })
    mocks.findMany.mockResolvedValue([])
    mocks.goalFindMany.mockResolvedValue([
      { id: 'goal-1', title: '项目文档', progress: 10 },
    ])
    mocks.chatCompletion.mockResolvedValue({
      content: JSON.stringify({
        summary: '文档需要处理',
        priority: 'urgent',
        actionType: 'reply',
        linkedGoalId: 'goal-999',
        replyDraft: '我已联系所有人。',
        reasons: ['x'],
      }),
    })

    const result = await triageInboxItem('personal-1', 'inbox-1')

    expect(result?.triage.actionType).toBe('task')
    expect(result?.triage.replyDraft).toBe('')
    expect(result?.triage.linkedGoalId).toBe('goal-1')
  })

  it('falls back to local rules when the model fails', async () => {
    mocks.findFirst.mockResolvedValue({
      id: 'inbox-1',
      agentId: 'personal-1',
      source: 'calendar',
      kind: 'event',
      title: '产品评审',
      summary: '今天截止',
      content: '',
      sender: '',
      priority: 'medium',
      dueAt: null,
      metadata: '{}',
    })
    mocks.findMany.mockResolvedValue([])
    mocks.chatCompletion.mockRejectedValue(new Error('model unavailable'))

    const result = await triageInboxItem('personal-1', 'inbox-1')

    expect(result?.triage).toEqual(expect.objectContaining({
      actionType: 'schedule',
      priority: 'high',
      replyDraft: '',
      reasons: ['模型不可用，按来源与时间规则生成建议'],
    }))
  })

  it('merges a duplicate item while preserving both source records', async () => {
    const source = {
      id: 'inbox-2',
      agentId: 'personal-1',
      source: 'matrix',
      externalId: 'matrix-1',
      title: '投资人更新',
      summary: 'Matrix 摘要',
      content: '来自 Matrix 的消息',
      sender: 'investor@example.com',
      url: '',
      status: 'unread',
      priority: 'urgent',
      occurrredAt: new Date('2026-12-30T09:00:00.000Z'),
      metadata: JSON.stringify({ triage: { duplicateOf: 'inbox-1' } }),
    }
    const target = {
      id: 'inbox-1',
      agentId: 'personal-1',
      source: 'email',
      externalId: 'email-1',
      title: '投资人更新',
      summary: '邮件摘要',
      content: '来自邮件的正文',
      sender: 'investor@example.com',
      url: 'https://example.com/mail',
      status: 'unread',
      priority: 'medium',
      occurrredAt: new Date('2026-12-30T08:00:00.000Z'),
      metadata: JSON.stringify({ triage: { duplicateOf: 'inbox-2' }, kept: true }),
    }
    mocks.findFirst
      .mockResolvedValueOnce(source)
      .mockResolvedValueOnce(target)
    mocks.update
      .mockResolvedValueOnce({ ...target, priority: 'urgent' })
      .mockResolvedValueOnce({ ...source, status: 'archived' })

    const result = await mergeInboxItems('personal-1', 'inbox-2', 'inbox-1')

    expect(result.ok).toBe(true)
    expect(result.reused).toBe(false)
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: 'inbox-2', agentId: 'personal-1' },
    })
    expect(mocks.findFirst).toHaveBeenCalledWith({
      where: { id: 'inbox-1', agentId: 'personal-1' },
    })
    const targetCall = mocks.update.mock.calls[0][0]
    expect(targetCall.where).toEqual({ id: 'inbox-1' })
    expect(targetCall.data.priority).toBe('urgent')
    expect(targetCall.data.summary).toBe('邮件摘要\n\nMatrix 摘要')
    expect(targetCall.data.content).toContain('[合并自 matrix]\n来自 Matrix 的消息')
    expect(targetCall.data.metadata).toContain('"mergedSources"')
    expect(targetCall.data.metadata).not.toContain('"triage"')
    const sourceCall = mocks.update.mock.calls[1][0]
    expect(sourceCall.where).toEqual({ id: 'inbox-2' })
    expect(sourceCall.data.status).toBe('archived')
    expect(sourceCall.data.snoozedUntil).toBeNull()
    expect(sourceCall.data.metadata).toContain('"mergedIntoId":"inbox-1"')
  })

  it('returns the previous merge result idempotently', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({
        id: 'inbox-2',
        status: 'archived',
        metadata: JSON.stringify({ mergedIntoId: 'inbox-1' }),
      })
      .mockResolvedValueOnce({ id: 'inbox-1', status: 'unread', metadata: '{}' })

    const result = await mergeInboxItems('personal-1', 'inbox-2', 'inbox-1')

    expect(result.ok).toBe(true)
    expect(result.reused).toBe(true)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('refuses to merge into a closed or same item', async () => {
    const same = await mergeInboxItems('personal-1', 'inbox-1', 'inbox-1')
    expect(same).toEqual({ ok: false, reason: 'invalid' })
    expect(mocks.findFirst).not.toHaveBeenCalled()

    mocks.findFirst
      .mockResolvedValueOnce({ id: 'inbox-2', status: 'unread', metadata: '{}' })
      .mockResolvedValueOnce({ id: 'inbox-1', status: 'done', metadata: '{}' })
    const closed = await mergeInboxItems('personal-1', 'inbox-2', 'inbox-1')
    expect(closed).toEqual({ ok: false, reason: 'target_closed' })
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('builds batch triage suggestions without writing or executing them', async () => {
    mocks.findMany.mockResolvedValue([
      {
        id: 'inbox-a',
        source: 'email',
        kind: 'message',
        title: '项目更新',
        summary: '',
        content: '',
        sender: 'a@example.com',
        priority: 'medium',
        dueAt: null,
        metadata: '{}',
      },
      {
        id: 'inbox-b',
        source: 'document',
        kind: 'document',
        title: '会议纪要',
        summary: '',
        content: '',
        sender: '',
        priority: 'low',
        dueAt: null,
        metadata: '{}',
      },
    ])
    mocks.goalFindMany.mockResolvedValue([
      { id: 'goal-1', title: '项目更新', progress: 20 },
    ])
    mocks.chatCompletion.mockResolvedValue({
      content: JSON.stringify({
        actionType: 'archive',
        priority: 'low',
        linkedGoalId: 'goal-1',
        reasons: ['低风险通知'],
      }),
    })

    const suggestions = await triageInboxBatch('personal-1', { limit: 10 })

    expect(suggestions).toHaveLength(2)
    expect(suggestions[0]).toEqual(expect.objectContaining({
      itemId: 'inbox-a',
      actionType: 'archive',
      priority: 'low',
      linkedGoalId: 'goal-1',
    }))
    expect(mocks.update).not.toHaveBeenCalled()
    expect(mocks.taskCreate).not.toHaveBeenCalled()
  })

  it('applies only confirmed low-risk batch actions and counts skips', async () => {
    const archiveItem = {
      id: 'inbox-archive',
      agentId: 'personal-1',
      source: 'manual',
      title: '低风险通知',
      summary: '',
      content: '',
      priority: 'low',
      status: 'unread',
      metadata: JSON.stringify({ triage: { actionType: 'archive' } }),
    }
    const taskItem = {
      ...archiveItem,
      id: 'inbox-task',
      title: '需要处理的事项',
      source: 'email',
      metadata: JSON.stringify({ triage: { actionType: 'task' } }),
    }
    const replyItem = {
      ...archiveItem,
      id: 'inbox-reply',
      title: '需要回复的邮件',
      source: 'email',
      metadata: JSON.stringify({ triage: { actionType: 'reply' } }),
    }
    const closedItem = {
      ...archiveItem,
      id: 'inbox-closed',
      status: 'done',
    }
    mocks.findMany.mockResolvedValue([archiveItem, taskItem, replyItem, closedItem])
    mocks.findFirst.mockResolvedValue(taskItem)

    const result = await applyInboxTriageBatch('personal-1', {
      itemIds: ['inbox-archive', 'inbox-task', 'inbox-reply', 'inbox-closed', 'missing'],
      applyArchive: true,
      applySnooze: true,
      applyTask: true,
      snoozeHours: 12,
    })

    expect(result.processed).toBe(3)
    expect(result.skipped).toBe(2)
    expect(result.archived).toBe(1)
    expect(result.snoozed).toBe(1)
    expect(result.tasksCreated).toBe(1)
    expect(result.errors).toEqual([])
    expect(mocks.taskCreate).toHaveBeenCalledOnce()
    expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'inbox-archive' },
      data: { status: 'archived', snoozedUntil: null },
    }))
    const snoozeCall = mocks.update.mock.calls.find((call: unknown[]) => (
      (call[0] as { where?: { id?: string } }).where?.id === 'inbox-reply'
    ))
    expect(snoozeCall).toBeDefined()
    if (snoozeCall) {
      expect((snoozeCall[0] as { data: { status: string } }).data.status).toBe('snoozed')
    }
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      source: 'inbox_converted',
      sourceId: 'inbox-task',
    }))
  })
})
