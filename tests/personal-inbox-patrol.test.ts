import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxFindMany: vi.fn(),
  agentFindMany: vi.fn(),
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
  triageInboxItem: vi.fn(),
  applyInboxTriageBatch: vi.fn(),
  resolveAgentPushOwner: vi.fn(),
  dispatchPersonalPush: vi.fn(),
  recordPersonalOutcome: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: { findMany: mocks.inboxFindMany },
    agent: { findMany: mocks.agentFindMany },
    userPreference: { findUnique: mocks.prefFindUnique, upsert: mocks.prefUpsert },
  },
}))
vi.mock('@/lib/personal-inbox', () => ({
  triageInboxItem: mocks.triageInboxItem,
  applyInboxTriageBatch: mocks.applyInboxTriageBatch,
}))
vi.mock('@/lib/personal-push', () => ({
  resolveAgentPushOwner: mocks.resolveAgentPushOwner,
  dispatchPersonalPush: mocks.dispatchPersonalPush,
}))
vi.mock('@/lib/personal-flywheel', () => ({
  recordPersonalOutcome: mocks.recordPersonalOutcome,
}))

import {
  applyInboxPatrolDigest,
  getInboxPatrolDigest,
  getInboxPatrolHistory,
  inboxPatrolDateKey,
  runInboxPatrolForAgent,
  runInboxPatrols,
  PERSONAL_INBOX_PATROL_PREF_KEY,
  getInboxPatrolPolicy,
  getInboxPatrolExperiments,
  normalizeInboxPatrolPolicy,
  saveInboxPatrolPolicy,
  rollbackInboxPatrolPolicy,
  startInboxPatrolExperiment,
  startInboxPatrolExperimentSeries,
  adoptInboxPatrolExperiment,
  discardInboxPatrolExperiment,
} from '@/lib/personal-inbox-patrol'
import {
  assignInboxPatrolExperimentArm,
} from '@/lib/personal-patrol-policy'

const NOW = new Date(2026, 11, 30, 9, 0, 0)

function inboxRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'inbox-1',
    title: '客户邮件',
    source: 'email',
    priority: 'high',
    status: 'unread',
    summary: '',
    dueAt: null,
    metadata: '{}',
    updatedAt: NOW,
    ...overrides,
  }
}

describe('personal inbox daily patrol', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveAgentPushOwner.mockResolvedValue('user-1')
    mocks.dispatchPersonalPush.mockResolvedValue({ delivered: 1, failed: 0, skipped: 0 })
    mocks.prefFindUnique.mockResolvedValue(null)
    mocks.prefUpsert.mockResolvedValue({})
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.agentFindMany.mockResolvedValue([])
    mocks.triageInboxItem.mockResolvedValue(null)
    mocks.applyInboxTriageBatch.mockResolvedValue({
      processed: 0, skipped: 0, archived: 0, snoozed: 0, tasksCreated: 0, errors: [], actions: [],
    })
    mocks.recordPersonalOutcome.mockResolvedValue({ id: 'candidate-1' })
  })

  it('triages untriaged high priority items by moonbit plan and pushes a pending digest', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({ id: 'inbox-urgent', title: '紧急投诉', priority: 'urgent' }),
      inboxRow({
        id: 'inbox-high',
        title: '合同确认',
        priority: 'high',
        dueAt: new Date(NOW.getTime() + 3_600_000),
      }),
      inboxRow({
        id: 'inbox-fresh',
        title: '已分诊事件',
        priority: 'high',
        metadata: JSON.stringify({
          triage: {
            actionType: 'task',
            priority: 'high',
            summary: '此前已生成建议',
            generatedAt: NOW.toISOString(),
          },
        }),
      }),
    ])
    mocks.triageInboxItem.mockImplementation(async (_agentId: string, itemId: string) => {
      if (itemId === 'inbox-urgent') {
        return {
          item: { id: 'inbox-urgent', title: '紧急投诉', source: 'email', priority: 'urgent' },
          triage: {
            actionType: 'reply',
            priority: 'urgent',
            summary: '需要立即回复',
            replyDraft: '您好，我们马上处理。',
            duplicateOf: '',
            linkedGoalId: '',
          },
        }
      }
      return {
        item: { id: 'inbox-high', title: '合同确认', source: 'email', priority: 'high' },
        triage: {
          actionType: 'task',
          priority: 'high',
          summary: '转成任务跟进',
          replyDraft: '',
          duplicateOf: '',
          linkedGoalId: 'goal-1',
        },
      }
    })

    const digest = await runInboxPatrolForAgent('agent-1', { now: NOW })

    expect(mocks.triageInboxItem.mock.calls.map((call) => call[1])).toEqual([
      'inbox-urgent',
      'inbox-high',
    ])
    expect(digest).toEqual(expect.objectContaining({
      agentId: 'agent-1',
      dateKey: inboxPatrolDateKey(NOW),
      scanned: 3,
      triaged: 2,
      failed: 0,
      remainingUntriaged: 0,
      pushed: true,
    }))
    expect(digest.counts).toEqual({ reply: 1, task: 2, schedule: 0, archive: 0, merge: 0 })
    expect(digest.pendingConfirm.map((item) => item.itemId)).toEqual([
      'inbox-urgent',
      'inbox-fresh',
      'inbox-high',
    ])
    expect(digest.pendingConfirm[0]).toEqual(expect.objectContaining({
      actionType: 'reply',
      priority: 'urgent',
      reason: 'reply_suggested',
      hasReplyDraft: true,
    }))

    expect(mocks.dispatchPersonalPush).toHaveBeenCalledTimes(1)
    const [agentId, event, dedupeKey, payload] = mocks.dispatchPersonalPush.mock.calls[0]
    expect(agentId).toBe('agent-1')
    expect(event).toBe('inbox_patrol')
    expect(dedupeKey).toBe(`agent-1:${inboxPatrolDateKey(NOW)}`)
    expect(payload).toEqual({
      kind: 'inbox_patrol',
      dateKey: inboxPatrolDateKey(NOW),
      count: 3,
      scanned: 3,
      triaged: 2,
      items: [
        expect.objectContaining({ itemId: 'inbox-urgent', actionType: 'reply', reason: 'reply_suggested' }),
        expect.objectContaining({ itemId: 'inbox-fresh', actionType: 'task' }),
        expect.objectContaining({ itemId: 'inbox-high', actionType: 'task' }),
      ],
    })

    expect(mocks.prefUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_key: { userId: 'user-1', key: PERSONAL_INBOX_PATROL_PREF_KEY } },
    }))
    const saved = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value) as {
      agents: Record<string, { dateKey: string; pendingConfirm: unknown[] }>
    }
    expect(saved.agents['agent-1'].dateKey).toBe(inboxPatrolDateKey(NOW))
    expect(saved.agents['agent-1'].pendingConfirm).toHaveLength(3)
  })

  it('re-triages stale items and skips fresh triage results', async () => {
    const staleGeneratedAt = new Date(NOW.getTime() - 3_600_000).toISOString()
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({
        id: 'inbox-stale',
        title: '内容已更新',
        metadata: JSON.stringify({
          triage: {
            actionType: 'task',
            priority: 'high',
            summary: '旧建议',
            generatedAt: staleGeneratedAt,
          },
        }),
        updatedAt: NOW,
      }),
      inboxRow({
        id: 'inbox-fresh',
        title: '仍然有效',
        metadata: JSON.stringify({
          triage: {
            actionType: 'task',
            priority: 'high',
            summary: '新建议',
            generatedAt: NOW.toISOString(),
          },
        }),
        updatedAt: NOW,
      }),
    ])
    mocks.triageInboxItem.mockResolvedValue({
      item: { id: 'inbox-stale', title: '内容已更新', source: 'email', priority: 'high' },
      triage: {
        actionType: 'reply',
        priority: 'high',
        summary: '重分诊建议',
        replyDraft: '',
        duplicateOf: '',
        linkedGoalId: '',
      },
    })

    const digest = await runInboxPatrolForAgent('agent-1', { now: NOW })

    expect(mocks.triageInboxItem).toHaveBeenCalledTimes(1)
    expect(mocks.triageInboxItem).toHaveBeenCalledWith('agent-1', 'inbox-stale')
    expect(digest.triaged).toBe(1)
    expect(digest.pendingConfirm).toHaveLength(2)
  })

  it('gates automatic patrols until 08:00 local and runs each agent once per day', async () => {
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1', createdBy: 'user-1' }])
    mocks.inboxFindMany.mockResolvedValue([])

    const tooEarly = await runInboxPatrols(new Date(2026, 11, 30, 7, 30, 0))
    expect(tooEarly).toEqual({ agents: 1, ran: 0, triaged: 0, pushed: 0, deliveryPending: 0 })
    expect(mocks.inboxFindMany).not.toHaveBeenCalled()

    const morning = new Date(2026, 11, 30, 9, 0, 0)
    const first = await runInboxPatrols(morning)
    expect(first).toEqual({ agents: 1, ran: 1, triaged: 0, pushed: 0, deliveryPending: 0 })

    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        agents: { 'agent-1': { dateKey: inboxPatrolDateKey(morning), ranAt: morning.toISOString() } },
      }),
    })
    mocks.inboxFindMany.mockClear()
    const second = await runInboxPatrols(new Date(2026, 11, 30, 10, 0, 0))
    expect(second).toEqual({ agents: 1, ran: 0, triaged: 0, pushed: 0, deliveryPending: 0 })
    expect(mocks.inboxFindMany).not.toHaveBeenCalled()
  })

  it('skips push when every suggestion is archive-only', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({ id: 'inbox-ad', title: '广告邮件', priority: 'high' }),
    ])
    mocks.triageInboxItem.mockResolvedValue({
      item: { id: 'inbox-ad', title: '广告邮件', source: 'email', priority: 'high' },
      triage: {
        actionType: 'archive',
        priority: 'low',
        summary: '营销邮件',
        replyDraft: '',
        duplicateOf: '',
        linkedGoalId: '',
      },
    })

    const digest = await runInboxPatrolForAgent('agent-1', { now: NOW })

    expect(digest.pendingConfirm).toEqual([])
    expect(digest.applyCandidates.map((item) => item.itemId)).toEqual(['inbox-ad'])
    expect(digest.counts.archive).toBe(1)
    expect(digest.pushed).toBe(false)
    expect(mocks.dispatchPersonalPush).not.toHaveBeenCalled()
  })

  it('marks the sweep as delivery pending when a pending digest cannot be pushed', async () => {
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1', createdBy: 'user-1' }])
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({
        id: 'inbox-task',
        title: '待确认任务',
        priority: 'high',
        metadata: JSON.stringify({
          triage: {
            actionType: 'task',
            priority: 'high',
            summary: '转任务',
            generatedAt: NOW.toISOString(),
          },
        }),
      }),
    ])
    mocks.dispatchPersonalPush.mockResolvedValue({ delivered: 0, failed: 0, skipped: 1 })

    const result = await runInboxPatrols(NOW)

    expect(result).toEqual({
      agents: 1,
      ran: 1,
      triaged: 0,
      pushed: 0,
      deliveryPending: 1,
    })
  })

  it('isolates per-item triage failures and still persists the digest', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({ id: 'inbox-fail', title: '坏事件', priority: 'urgent' }),
      inboxRow({ id: 'inbox-ok', title: '正常事件', priority: 'high' }),
    ])
    mocks.triageInboxItem.mockImplementation(async (_agentId: string, itemId: string) => {
      if (itemId === 'inbox-fail') throw new Error('model down')
      return {
        item: { id: 'inbox-ok', title: '正常事件', source: 'email', priority: 'high' },
        triage: {
          actionType: 'task',
          priority: 'high',
          summary: '跟进',
          replyDraft: '',
          duplicateOf: '',
          linkedGoalId: '',
        },
      }
    })

    const digest = await runInboxPatrolForAgent('agent-1', { now: NOW })
    expect(digest.triaged).toBe(1)
    expect(digest.failed).toBe(1)
    expect(mocks.prefUpsert).toHaveBeenCalledTimes(1)
  })

  it('reads the latest stored digest for an agent', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        agents: {
          'agent-1': {
            dateKey: '2026-12-30',
            ranAt: NOW.toISOString(),
            scanned: 2,
            triaged: 1,
            failed: 0,
            remainingUntriaged: 0,
            pendingConfirm: [],
            counts: { reply: 1, task: 0, schedule: 0, archive: 0, merge: 0 },
            pushed: false,
          },
        },
      }),
    })

    const digest = await getInboxPatrolDigest('agent-1')
    expect(digest).toEqual(expect.objectContaining({
      agentId: 'agent-1',
      dateKey: '2026-12-30',
      scanned: 2,
      triaged: 1,
    }))
  })

  it('appends patrol runs to history and returns newest entries first', async () => {
    const oldDigest = {
      agentId: 'agent-1',
      dateKey: '2026-12-29',
      ranAt: new Date(NOW.getTime() - 86_400_000).toISOString(),
      scanned: 1, triaged: 0, failed: 0, remainingUntriaged: 0,
      pendingConfirm: [],
      counts: { reply: 0, task: 0, schedule: 0, archive: 0, merge: 0 },
      pushed: false,
    }
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        agents: { 'agent-1': oldDigest },
        history: { 'agent-1': [oldDigest] },
      }),
    })
    mocks.inboxFindMany.mockResolvedValue([])

    await runInboxPatrolForAgent('agent-1', { now: NOW })

    expect(mocks.prefUpsert).toHaveBeenCalledTimes(1)
    const saved = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value) as {
      agents: Record<string, { dateKey: string }>
      history: Record<string, Array<{ dateKey: string }>>
    }
    expect(saved.history['agent-1'].map((entry) => entry.dateKey)).toEqual([
      inboxPatrolDateKey(NOW),
      '2026-12-29',
    ])

    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify(saved) })
    const history = await getInboxPatrolHistory('agent-1', 1)
    expect(history).toHaveLength(1)
    expect(history[0].dateKey).toBe(inboxPatrolDateKey(NOW))
  })

  it('applies low-risk suggestions from the latest digest and prunes processed items', async () => {
    const digest = {
      agentId: 'agent-1',
      dateKey: inboxPatrolDateKey(NOW),
      ranAt: NOW.toISOString(),
      policyExperiment: {
        id: 'exp-apply',
        arm: 'candidate',
        controlVersion: 2,
      },
      scanned: 3, triaged: 2, failed: 0, remainingUntriaged: 0,
      pendingConfirm: [
        {
          itemId: 'inbox-task', title: '合同确认', priority: 'high', actionType: 'task',
          summary: '转任务', reason: 'task_suggested', source: 'email', duplicateOf: '',
          linkedGoalId: '', hasReplyDraft: false,
        },
        {
          itemId: 'inbox-reply', title: '客户邮件', priority: 'urgent', actionType: 'reply',
          summary: '回复', reason: 'reply_suggested', source: 'email', duplicateOf: '',
          linkedGoalId: '', hasReplyDraft: true,
        },
      ],
      counts: { reply: 1, task: 1, schedule: 0, archive: 0, merge: 0 },
      pushed: true,
    }
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({ agents: { 'agent-1': digest }, history: { 'agent-1': [digest] } }),
    })
    mocks.applyInboxTriageBatch.mockResolvedValue({
      processed: 1,
      skipped: 1,
      archived: 0,
      snoozed: 0,
      tasksCreated: 1,
      errors: [],
      actions: [{
        itemId: 'inbox-task',
        title: '合同确认',
        action: 'task_created',
        detail: '已创建任务 task-1',
      }],
    })

    const result = await applyInboxPatrolDigest('agent-1', { itemIds: ['inbox-task', 'other'] })

    expect(mocks.applyInboxTriageBatch).toHaveBeenCalledWith('agent-1', {
      itemIds: ['inbox-task'],
      applyArchive: true,
      applyTask: true,
      applySnooze: false,
      snoozeHours: undefined,
    })
    expect(result.applied?.tasksCreated).toBe(1)
    expect(result.digest?.pendingConfirm.map((item) => item.itemId)).toEqual(['inbox-reply'])

    const saved = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value) as {
      agents: Record<string, {
        pendingConfirm: Array<{ itemId: string }>
        appliedItems: Array<{ itemId: string; action: string; mode: string }>
      }>
      history: Record<string, Array<{ pendingConfirm: Array<{ itemId: string }> }>>
    }
    expect(saved.agents['agent-1'].pendingConfirm.map((item) => item.itemId)).toEqual(['inbox-reply'])
    expect(saved.history['agent-1'][0].pendingConfirm.map((item) => item.itemId)).toEqual(['inbox-reply'])
    expect(saved.agents['agent-1'].appliedItems).toEqual([
      expect.objectContaining({
        itemId: 'inbox-task',
        action: 'task_created',
        mode: 'manual',
      }),
    ])
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      source: 'inbox_patrol_applied',
      outcome: expect.objectContaining({
        mode: 'manual',
        tasksCreated: 1,
        policyExperiment: {
          id: 'exp-apply',
          arm: 'candidate',
          controlVersion: 2,
        },
        auditItems: [expect.objectContaining({ itemId: 'inbox-task', mode: 'manual' })],
      }),
    }))
  })

  it('returns a null apply result when no digest exists', async () => {
    const result = await applyInboxPatrolDigest('agent-1')
    expect(result).toEqual({ applied: null, digest: null })
    expect(mocks.applyInboxTriageBatch).not.toHaveBeenCalled()
  })

  it('normalizes and persists a per-agent patrol auto-apply policy', async () => {
    expect(normalizeInboxPatrolPolicy({
      enabled: true,
      minPriority: 'invalid',
      autoArchive: false,
      autoTask: true,
      maxPerRun: 99,
    })).toEqual({
      version: 1,
      enabled: true,
      minPriority: 'high',
      autoArchive: false,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 10,
    })

    expect(normalizeInboxPatrolPolicy({
      enabled: true,
      minPriority: 'medium',
      archiveMinPriority: 'low',
      taskMinPriority: 'urgent',
      autoArchive: true,
      autoTask: true,
      sourceMinPriority: JSON.parse(
        '{"email":"high","matrix":"invalid","calendar":"medium","":"low","__proto__":"urgent","constructor":"low"}'
      ),
    })).toEqual({
      version: 1,
      enabled: true,
      minPriority: 'medium',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'low',
      taskMinPriority: 'urgent',
      sourceMinPriority: {
        calendar: 'medium',
        email: 'high',
      },
      maxPerRun: 3,
    })

    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify({ agents: {}, history: {} }) })
    const saved = await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'medium',
      autoArchive: true,
      autoTask: false,
      maxPerRun: 0,
    })
    expect(saved.maxPerRun).toBe(1)
    const stored = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value) as {
      policies: Record<string, unknown>
      policyHistory: Record<string, Array<{ version: number; actor: string; policy: unknown }>>
    }
    expect(stored.policies['agent-1']).toEqual(saved)
    expect(stored.policyHistory['agent-1']).toHaveLength(1)
    expect(stored.policyHistory['agent-1'][0]).toEqual(expect.objectContaining({
      version: saved.version,
      actor: 'manual',
      policy: saved,
    }))

    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify(stored) })
    await expect(getInboxPatrolPolicy('agent-1')).resolves.toEqual(saved)
  })

  it('stores at most twenty policy revisions and rolls back to a selected version', async () => {
    mocks.prefFindUnique.mockResolvedValue(null)
    mocks.prefUpsert.mockImplementation(async (input: {
      update: { value: string }
    }) => {
      mocks.prefFindUnique.mockResolvedValue({ value: input.update.value })
      return {}
    })
    let latest
    for (let index = 1; index <= 21; index += 1) {
      latest = await saveInboxPatrolPolicy('agent-1', {
        enabled: index % 2 === 0,
        minPriority: index % 4 === 0 ? 'urgent' : 'high',
        autoArchive: true,
        autoTask: false,
        maxPerRun: 1,
      }, { actor: 'recommendation' })
      void mocks.prefFindUnique
    }
    expect(latest.version).toBe(22)
    const firstStored = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value) as {
      policyHistory: Record<string, Array<{ version: number; previous: { version: number }; policy: { version: number } }>>
    }
    expect(firstStored.policyHistory['agent-1']).toHaveLength(1)
    expect(firstStored.policyHistory['agent-1'][0].version).toBe(2)
    const latestStored = JSON.parse(mocks.prefUpsert.mock.calls.at(-1)![0].update.value) as {
      policyHistory: Record<string, Array<{ version: number }>>
    }
    expect(latestStored.policyHistory['agent-1']).toHaveLength(20)
    expect(latestStored.policyHistory['agent-1'][0].version).toBe(22)
    expect(latestStored.policyHistory['agent-1'].map((entry) => entry.version)).toEqual(
      Array.from({ length: 20 }, (_, index) => 22 - index)
    )

    const rolledBack = await rollbackInboxPatrolPolicy('agent-1', 5)
    expect(rolledBack?.version).toBe(23)
    const rollbackStored = JSON.parse(mocks.prefUpsert.mock.calls.at(-1)![0].update.value) as {
      policyHistory: Record<string, Array<{
        version: number
        actor: string
        rollbackFromVersion?: number
        policy: { version: number }
      }>>
    }
    expect(rollbackStored.policyHistory['agent-1'][0]).toEqual(expect.objectContaining({
      version: 23,
      actor: 'rollback',
      rollbackFromVersion: 5,
      policy: expect.objectContaining({ version: 23 }),
    }))
    expect(rollbackStored.policyHistory['agent-1']).toHaveLength(20)

    await expect(rollbackInboxPatrolPolicy('agent-1', 999)).resolves.toBeNull()
  })

  it('auto-applies only policy-eligible patrol suggestions and keeps manual review items', async () => {
    const digest = {
      agentId: 'agent-1',
      dateKey: inboxPatrolDateKey(NOW),
      ranAt: NOW.toISOString(),
      scanned: 3,
      triaged: 0,
      failed: 0,
      remainingUntriaged: 0,
      pendingConfirm: [
        {
          itemId: 'inbox-archive', title: '广告邮件', priority: 'high', actionType: 'archive',
          summary: '可归档', reason: 'archive', source: 'email', duplicateOf: '',
          linkedGoalId: '', hasReplyDraft: false,
        },
        {
          itemId: 'inbox-reply', title: '客户邮件', priority: 'urgent', actionType: 'reply',
          summary: '需要回复', reason: 'reply_suggested', source: 'email', duplicateOf: '',
          linkedGoalId: '', hasReplyDraft: true,
        },
      ],
      counts: { reply: 1, task: 0, schedule: 0, archive: 1, merge: 0 },
      pushed: false,
    }
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        agents: { 'agent-1': digest },
        history: { 'agent-1': [digest] },
        policies: {
          'agent-1': {
            enabled: true,
            minPriority: 'high',
            autoArchive: true,
            autoTask: true,
            maxPerRun: 3,
          },
        },
      }),
    })
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({
        id: 'inbox-archive',
        title: '广告邮件',
        priority: 'high',
        metadata: JSON.stringify({
          triage: {
            actionType: 'archive',
            priority: 'high',
            summary: '可归档',
            generatedAt: NOW.toISOString(),
          },
        }),
      }),
      inboxRow({
        id: 'inbox-reply',
        title: '客户邮件',
        priority: 'urgent',
        metadata: JSON.stringify({
          triage: {
            actionType: 'reply',
            priority: 'urgent',
            summary: '需要回复',
            replyDraft: '稍后回复',
            generatedAt: NOW.toISOString(),
          },
        }),
      }),
      inboxRow({
        id: 'inbox-duplicate',
        title: '重复广告邮件',
        priority: 'high',
        metadata: JSON.stringify({
          triage: {
            actionType: 'archive',
            priority: 'high',
            summary: '疑似重复',
            duplicateOf: 'inbox-archive',
            generatedAt: NOW.toISOString(),
          },
        }),
      }),
    ])
    mocks.applyInboxTriageBatch.mockResolvedValue({
      processed: 1,
      skipped: 0,
      archived: 1,
      snoozed: 0,
      tasksCreated: 0,
      errors: [],
      actions: [{
        itemId: 'inbox-archive',
        title: '广告邮件',
        source: 'email',
        action: 'archived',
        detail: '已按确认归档',
      }],
    })

    const result = await runInboxPatrolForAgent('agent-1', { now: NOW })

    expect(mocks.applyInboxTriageBatch).toHaveBeenCalledWith('agent-1', {
      itemIds: ['inbox-archive'],
      applyArchive: true,
      applyTask: true,
      applySnooze: false,
      snoozeHours: undefined,
    })
    expect(result.autoApplied).toEqual({
      policyVersion: 1,
      processed: 1,
      archived: 1,
      tasksCreated: 0,
      skipped: 0,
      failed: 0,
      byAction: { archive: 1, task: 0 },
      bySource: { email: 1 },
    })
    expect(result.appliedItems).toEqual([
      expect.objectContaining({
        itemId: 'inbox-archive',
        action: 'archived',
        mode: 'automatic',
      }),
    ])
    expect(result.applyCandidates).toEqual([])
    expect(result.pendingConfirm.map((item) => item.itemId)).toEqual([
      'inbox-reply',
      'inbox-duplicate',
    ])
    expect(mocks.dispatchPersonalPush.mock.calls[0][3]).toEqual(expect.objectContaining({
      count: 2,
      items: [
        expect.objectContaining({ itemId: 'inbox-reply' }),
        expect.objectContaining({ itemId: 'inbox-duplicate' }),
      ],
    }))
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      source: 'inbox_patrol_applied',
      category: 'personal_patrol_apply',
      outcome: expect.objectContaining({ mode: 'automatic', archived: 1, policyVersion: 1 }),
    }))
  })

  it('applies per-action and per-source thresholds together', async () => {
    const digest = {
      agentId: 'agent-1',
      dateKey: inboxPatrolDateKey(NOW),
      ranAt: NOW.toISOString(),
      scanned: 2,
      triaged: 0,
      failed: 0,
      remainingUntriaged: 0,
      pendingConfirm: [],
      applyCandidates: [
        {
          itemId: 'inbox-email-medium', title: '邮件归档', priority: 'medium', actionType: 'archive',
          summary: '可归档', reason: 'archive', source: 'email', duplicateOf: '',
          linkedGoalId: '', hasReplyDraft: false,
        },
        {
          itemId: 'inbox-matrix-medium', title: '会议归档', priority: 'medium', actionType: 'archive',
          summary: '可归档', reason: 'archive', source: 'matrix', duplicateOf: '',
          linkedGoalId: '', hasReplyDraft: false,
        },
      ],
      counts: { reply: 0, task: 0, schedule: 0, archive: 2, merge: 0 },
      pushed: false,
    }
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        agents: { 'agent-1': digest },
        history: { 'agent-1': [digest] },
        policies: {
          'agent-1': {
            enabled: true,
            minPriority: 'high',
            autoArchive: true,
            autoTask: true,
            archiveMinPriority: 'medium',
            taskMinPriority: 'high',
            sourceMinPriority: { email: 'high' },
            maxPerRun: 10,
          },
        },
      }),
    })
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({
        id: 'inbox-email-medium',
        title: '邮件归档',
        priority: 'high',
        metadata: JSON.stringify({
          triage: {
            actionType: 'archive',
            priority: 'medium',
            summary: '可归档',
            generatedAt: NOW.toISOString(),
          },
        }),
      }),
      inboxRow({
        id: 'inbox-matrix-medium',
        title: '会议归档',
        priority: 'high',
        source: 'matrix',
        metadata: JSON.stringify({
          triage: {
            actionType: 'archive',
            priority: 'medium',
            summary: '可归档',
            generatedAt: NOW.toISOString(),
          },
        }),
      }),
    ])
    mocks.applyInboxTriageBatch.mockResolvedValue({
      processed: 1,
      skipped: 0,
      archived: 1,
      snoozed: 0,
      tasksCreated: 0,
      errors: [],
      actions: [{
        itemId: 'inbox-matrix-medium',
        title: '会议归档',
        source: 'matrix',
        action: 'archived',
        detail: '已按确认归档',
      }],
    })

    const result = await runInboxPatrolForAgent('agent-1', { now: NOW })

    expect(mocks.applyInboxTriageBatch).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      itemIds: ['inbox-matrix-medium'],
    }))
    expect(result.applyCandidates.map((item) => item.itemId)).toEqual(['inbox-email-medium'])
    expect(result.autoApplied).toEqual({
      policyVersion: 1,
      processed: 1,
      archived: 1,
      tasksCreated: 0,
      skipped: 0,
      failed: 0,
      byAction: { archive: 1, task: 0 },
      bySource: { matrix: 1 },
    })
  })
})

describe('personal inbox patrol policy experiments', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveAgentPushOwner.mockResolvedValue('user-1')
    mocks.dispatchPersonalPush.mockResolvedValue({ delivered: 0, failed: 0, skipped: 0 })
    mocks.recordPersonalOutcome.mockResolvedValue({ id: 'candidate-1' })
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.agentFindMany.mockResolvedValue([])
  })

  function useMemoryPreference(initial: string | null = null) {
    let stored = initial
    mocks.prefFindUnique.mockImplementation(async () => (
      stored ? { value: stored } : null
    ))
    mocks.prefUpsert.mockImplementation(async (args: {
      create?: { value?: string }
      update?: { value?: string }
    }) => {
      stored = args.update?.value ?? args.create?.value ?? stored
      return {}
    })
    return () => stored
  }

  it('starts, adopts, and versions a reproducible patrol experiment', async () => {
    const readStored = useMemoryPreference()
    await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })

    const started = await startInboxPatrolExperiment('agent-1', {
      enabled: true,
      minPriority: 'medium',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: { email: 'medium' },
      maxPerRun: 99,
    }, { now: NOW })

    expect(started.ok).toBe(true)
    if (!started.ok) throw new Error('experiment did not start')
    expect(started.experiment).toEqual(expect.objectContaining({
      status: 'running',
      maxDurationDays: 21,
      controlVersion: 2,
      candidateFingerprint: expect.any(String),
    }))
    expect(started.experiment.candidatePolicy).toEqual(expect.objectContaining({
      version: 2,
      enabled: true,
      minPriority: 'medium',
      maxPerRun: 5,
      sourceMinPriority: { email: 'medium' },
    }))

    const duplicate = await startInboxPatrolExperiment('agent-1', {
      enabled: true,
      minPriority: 'low',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'low',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    }, { now: NOW })
    expect(duplicate).toEqual({ ok: false, reason: 'experiment_already_running' })

    const adopted = await adoptInboxPatrolExperiment(
      'agent-1',
      started.experiment.id,
      { reasonCode: 'quality_gain', confidence: 95, now: NOW }
    )
    expect(adopted.ok).toBe(true)
    if (!adopted.ok) throw new Error('experiment was not adopted')
    expect(adopted.policy?.version).toBe(3)
    expect(adopted.experiment).toEqual(expect.objectContaining({
      status: 'adopted',
      decisionReasonCode: 'quality_gain',
      decisionConfidence: 95,
      adoptedVersion: 3,
    }))

    const state = JSON.parse(readStored() || '{}') as {
      experiments: Record<string, Array<{
        status: string
        adoptedVersion?: number
        maxDurationDays?: number
      }>>
      policyHistory: Record<string, Array<{ version: number; actor: string }>>
    }
    expect(state.experiments['agent-1'][0]).toEqual(expect.objectContaining({
      status: 'adopted',
      maxDurationDays: 21,
      adoptedVersion: 3,
    }))
    expect(state.policyHistory['agent-1'][0]).toEqual(expect.objectContaining({
      version: 3,
      actor: 'experiment',
    }))
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'agent-1',
      source: 'patrol_experiment_decided',
      category: 'personal_patrol_experiment',
      outcome: expect.objectContaining({
        experimentId: started.experiment.id,
        decision: 'adopted',
        controlVersion: 2,
        adoptedVersion: 3,
      }),
    }))
  })

  it('persists experiment max duration and backfills legacy experiments', async () => {
    const readStored = useMemoryPreference()
    await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    const started = await startInboxPatrolExperiment('agent-1', {
      enabled: true,
      minPriority: 'medium',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    }, { now: NOW, maxDurationDays: 999 })
    if (!started.ok) throw new Error('experiment did not start')
    expect(started.experiment.maxDurationDays).toBe(60)

    const stored = JSON.parse(readStored() || '{}') as {
      experiments: Record<string, Array<Record<string, unknown>>>
    }
    expect(stored.experiments['agent-1'][0].maxDurationDays).toBe(60)

    delete stored.experiments['agent-1'][0].maxDurationDays
    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify(stored) })
    const legacy = await getInboxPatrolExperiments('agent-1')
    expect(legacy[0]?.maxDurationDays).toBe(21)
  })

  it('stops an active experiment when control policy changes', async () => {
    useMemoryPreference()
    await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    const started = await startInboxPatrolExperiment('agent-1', {
      enabled: true,
      minPriority: 'medium',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    }, { now: NOW })
    if (!started.ok) throw new Error('experiment did not start')

    await saveInboxPatrolPolicy('agent-1', {
      enabled: false,
      minPriority: 'urgent',
      autoArchive: false,
      autoTask: false,
      archiveMinPriority: 'urgent',
      taskMinPriority: 'urgent',
      sourceMinPriority: {},
      maxPerRun: 5,
    })

    const experiments = await getInboxPatrolExperiments('agent-1')
    expect(experiments[0]).toEqual(expect.objectContaining({
      id: started.experiment.id,
      status: 'discarded',
      decisionReasonCode: 'policy_changed',
    }))
  })

  it('assigns the deterministic candidate arm and applies its threshold during patrol', async () => {
    useMemoryPreference()
    await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    const started = await startInboxPatrolExperiment('agent-1', {
      enabled: true,
      minPriority: 'low',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'low',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    }, { now: NOW })
    if (!started.ok) throw new Error('experiment did not start')
    let candidateDay: Date | null = null
    for (let offset = 0; offset < 90; offset += 1) {
      const day = new Date(2026, 11, 30 + offset, 9, 0, 0)
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      if (assignInboxPatrolExperimentArm(started.experiment.id, key) === 'candidate') {
        candidateDay = day
        break
      }
    }
    if (!candidateDay) throw new Error('no candidate day found')
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({
        id: 'inbox-medium-archive',
        title: '可归档邮件',
        priority: 'high',
        metadata: JSON.stringify({
          triage: {
            actionType: 'archive',
            priority: 'medium',
            summary: '低风险归档',
            generatedAt: candidateDay.toISOString(),
          },
        }),
        updatedAt: candidateDay,
      }),
    ])
    mocks.applyInboxTriageBatch.mockResolvedValue({
      processed: 1,
      skipped: 0,
      archived: 1,
      snoozed: 0,
      tasksCreated: 0,
      errors: [],
      actions: [{
        itemId: 'inbox-medium-archive',
        title: '可归档邮件',
        source: 'email',
        action: 'archived',
        detail: '候选阈值自动归档',
      }],
    })

    const digest = await runInboxPatrolForAgent('agent-1', { now: candidateDay })

    expect(digest.policyExperiment).toEqual({
      id: started.experiment.id,
      arm: 'candidate',
      controlVersion: 2,
    })
    expect(digest.autoApplied).toEqual(expect.objectContaining({
      processed: 1,
      archived: 1,
      policyVersion: 2,
    }))
    expect(mocks.applyInboxTriageBatch).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      itemIds: ['inbox-medium-archive'],
      applyArchive: true,
    }))
    expect(await getInboxPatrolExperiments('agent-1')).toEqual([
      expect.objectContaining({
        id: started.experiment.id,
        status: 'running',
        maxDurationDays: 21,
      }),
    ])
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      source: 'inbox_patrol_applied',
      outcome: expect.objectContaining({
        policyExperiment: {
          id: started.experiment.id,
          arm: 'candidate',
          controlVersion: 2,
        },
      }),
    }))
  })

  it('discards an active experiment without changing the control policy', async () => {
    useMemoryPreference()
    await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    const started = await startInboxPatrolExperiment('agent-1', {
      enabled: true,
      minPriority: 'medium',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'medium',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    }, { now: NOW })
    if (!started.ok) throw new Error('experiment did not start')

    const discarded = await discardInboxPatrolExperiment(
      'agent-1',
      started.experiment.id,
      { reasonCode: 'quality_regression', confidence: 80, now: NOW }
    )

    expect(discarded.ok).toBe(true)
    if (!discarded.ok) throw new Error('experiment was not discarded')
    expect(discarded.experiment).toEqual(expect.objectContaining({
      status: 'discarded',
      decisionReasonCode: 'quality_regression',
    }))
    expect(await getInboxPatrolPolicy('agent-1')).toEqual(expect.objectContaining({
      version: 2,
      minPriority: 'high',
    }))
  })

  it('starts a validated multi-candidate series and adopts a recommended candidate', async () => {
    const readStored = useMemoryPreference()
    await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    const current = await getInboxPatrolPolicy('agent-1')
    const candidateOne = {
      ...current,
      minPriority: 'medium',
      archiveMinPriority: 'medium',
    }
    const candidateTwo = {
      ...current,
      minPriority: 'low',
      archiveMinPriority: 'low',
    }

    expect(await startInboxPatrolExperimentSeries('agent-1', [candidateOne], { now: NOW }))
      .toEqual({ ok: false, reason: 'candidate_count_invalid' })
    expect(await startInboxPatrolExperimentSeries(
      'agent-1',
      [current, candidateTwo],
      { now: NOW }
    )).toEqual({ ok: false, reason: 'candidate_unchanged' })
    expect(await startInboxPatrolExperimentSeries(
      'agent-1',
      [candidateOne, candidateOne],
      { now: NOW }
    )).toEqual({ ok: false, reason: 'candidate_duplicate' })

    const started = await startInboxPatrolExperimentSeries(
      'agent-1',
      [candidateOne, candidateTwo],
      { now: NOW, maxDurationDays: 14 }
    )
    expect(started.ok).toBe(true)
    if (!started.ok) throw new Error('series experiment did not start')
    expect(started.experiment.maxDurationDays).toBe(14)
    expect(started.experiment.candidates).toHaveLength(2)
    expect(started.experiment.candidates?.map((candidate) => candidate.id))
      .toEqual(['candidate-1', 'candidate-2'])
    expect(started.experiment.candidatePolicy).toEqual(
      started.experiment.candidates?.[0].policy
    )
    expect(started.experiment.candidateFingerprint).toBe(
      started.experiment.candidates?.[0].fingerprint
    )
    expect(started.experiment.candidates?.[1].policy.minPriority).toBe('low')
    expect(started.experiment.explorationBudget).toEqual({
      percent: 100,
      status: 'neutral',
      reasonCode: 'replay_insufficient',
    })

    const persisted = await getInboxPatrolExperiments('agent-1')
    expect(persisted[0]?.candidates).toHaveLength(2)
    expect(persisted[0]?.candidates?.[1].policy.maxPerRun).toBe(5)
    expect(persisted[0]?.explorationBudget).toEqual({
      percent: 100,
      status: 'neutral',
      reasonCode: 'replay_insufficient',
    })

    const duplicateSeries = await startInboxPatrolExperimentSeries(
      'agent-1',
      [{ ...current, minPriority: 'urgent' }, candidateTwo],
      { now: NOW }
    )
    expect(duplicateSeries).toEqual({ ok: false, reason: 'experiment_already_running' })

    const adopted = await adoptInboxPatrolExperiment(
      'agent-1',
      started.experiment.id,
      {
        candidateId: 'candidate-2',
        reasonCode: 'early_convergence',
        confidence: 80,
        now: NOW,
      }
    )
    expect(adopted.ok).toBe(true)
    if (!adopted.ok) throw new Error('series experiment was not adopted')
    expect(adopted.policy).toEqual(expect.objectContaining({
      version: 3,
      minPriority: 'low',
      archiveMinPriority: 'low',
    }))
    expect(adopted.experiment).toEqual(expect.objectContaining({
      status: 'adopted',
      adoptedCandidateId: 'candidate-2',
      adoptedVersion: 3,
    }))
    expect(readStored()).toContain('"adoptedCandidateId":"candidate-2"')
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      source: 'patrol_experiment_decided',
      outcome: expect.objectContaining({
        candidateCount: 2,
        adoptedCandidateId: 'candidate-2',
        adoptedCandidateFingerprint: started.experiment.candidates?.[1].fingerprint,
      }),
    }))
  })

  it('assigns a deterministic candidate and records candidate-level attribution during patrol', async () => {
    useMemoryPreference()
    await saveInboxPatrolPolicy('agent-1', {
      enabled: true,
      minPriority: 'high',
      autoArchive: true,
      autoTask: true,
      archiveMinPriority: 'high',
      taskMinPriority: 'high',
      sourceMinPriority: {},
      maxPerRun: 5,
    })
    const current = await getInboxPatrolPolicy('agent-1')
    const started = await startInboxPatrolExperimentSeries(
      'agent-1',
      [
        { ...current, minPriority: 'low', archiveMinPriority: 'low' },
        { ...current, minPriority: 'urgent', archiveMinPriority: 'urgent' },
      ],
      { now: NOW }
    )
    if (!started.ok) throw new Error('series experiment did not start')
    let candidateDay: Date | null = null
    for (let offset = 0; offset < 90; offset += 1) {
      const day = new Date(2026, 11, 30 + offset, 9, 0, 0)
      const key = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`
      if (assignInboxPatrolExperimentArm(started.experiment.id, key) === 'candidate') {
        candidateDay = day
        break
      }
    }
    if (!candidateDay) throw new Error('no candidate day found')
    mocks.inboxFindMany.mockResolvedValue([
      inboxRow({
        id: 'inbox-series-archive',
        title: '多候选可归档邮件',
        priority: 'high',
        metadata: JSON.stringify({
          triage: {
            actionType: 'archive',
            priority: 'medium',
            summary: '低风险归档',
            generatedAt: candidateDay.toISOString(),
          },
        }),
        updatedAt: candidateDay,
      }),
    ])
    mocks.applyInboxTriageBatch.mockResolvedValue({
      processed: 1,
      skipped: 0,
      archived: 1,
      snoozed: 0,
      tasksCreated: 0,
      errors: [],
      actions: [{
        itemId: 'inbox-series-archive',
        title: '多候选可归档邮件',
        source: 'email',
        action: 'archived',
        detail: '多候选阈值自动归档',
      }],
    })

    const digest = await runInboxPatrolForAgent('agent-1', { now: candidateDay })

    expect(digest.policyExperiment).toEqual({
      id: started.experiment.id,
      arm: 'candidate',
      controlVersion: 2,
      candidateId: 'candidate-1',
    })
    expect(digest.autoApplied).toEqual(expect.objectContaining({
      processed: 1,
      archived: 1,
      policyVersion: 2,
    }))
    expect(digest.explorationBudget).toEqual({
      percent: 100,
      status: 'neutral',
      reasonCode: 'replay_insufficient',
    })
    expect(mocks.recordPersonalOutcome).toHaveBeenCalledWith(expect.objectContaining({
      source: 'inbox_patrol_applied',
      outcome: expect.objectContaining({
        policyExperiment: {
          id: started.experiment.id,
          arm: 'candidate',
          controlVersion: 2,
          candidateId: 'candidate-1',
        },
        explorationBudget: {
          percent: 100,
          status: 'neutral',
          reasonCode: 'replay_insufficient',
        },
      }),
    }))
    const history = await getInboxPatrolHistory('agent-1')
    expect(history[0]?.policyExperiment).toEqual(expect.objectContaining({
      candidateId: 'candidate-1',
    }))
  })
})
