import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxFindMany: vi.fn(),
  agentFindMany: vi.fn(),
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
  triageInboxItem: vi.fn(),
  resolveAgentPushOwner: vi.fn(),
  dispatchPersonalPush: vi.fn(),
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
}))
vi.mock('@/lib/personal-push', () => ({
  resolveAgentPushOwner: mocks.resolveAgentPushOwner,
  dispatchPersonalPush: mocks.dispatchPersonalPush,
}))

import {
  getInboxPatrolDigest,
  inboxPatrolDateKey,
  runInboxPatrolForAgent,
  runInboxPatrols,
  PERSONAL_INBOX_PATROL_PREF_KEY,
} from '@/lib/personal-inbox-patrol'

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
    expect(tooEarly).toEqual({ agents: 1, ran: 0, triaged: 0, pushed: 0 })
    expect(mocks.inboxFindMany).not.toHaveBeenCalled()

    const morning = new Date(2026, 11, 30, 9, 0, 0)
    const first = await runInboxPatrols(morning)
    expect(first).toEqual({ agents: 1, ran: 1, triaged: 0, pushed: 0 })

    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        agents: { 'agent-1': { dateKey: inboxPatrolDateKey(morning), ranAt: morning.toISOString() } },
      }),
    })
    mocks.inboxFindMany.mockClear()
    const second = await runInboxPatrols(new Date(2026, 11, 30, 10, 0, 0))
    expect(second).toEqual({ agents: 1, ran: 0, triaged: 0, pushed: 0 })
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
    expect(digest.counts.archive).toBe(1)
    expect(digest.pushed).toBe(false)
    expect(mocks.dispatchPersonalPush).not.toHaveBeenCalled()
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
})
