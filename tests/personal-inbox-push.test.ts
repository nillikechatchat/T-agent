import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  inboxFindMany: vi.fn(),
  agentFindMany: vi.fn(),
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
  resolveAgentPushOwner: vi.fn(),
  hasSubscribedPushChannel: vi.fn(),
  dispatchPersonalPush: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    personalInboxItem: { findMany: mocks.inboxFindMany },
    agent: { findMany: mocks.agentFindMany },
    userPreference: { findUnique: mocks.prefFindUnique, upsert: mocks.prefUpsert },
  },
}))
vi.mock('@/lib/personal-push', () => ({
  resolveAgentPushOwner: mocks.resolveAgentPushOwner,
  hasSubscribedPushChannel: mocks.hasSubscribedPushChannel,
  dispatchPersonalPush: mocks.dispatchPersonalPush,
}))

import {
  notifyInboxPriorityForAgent,
  notifyInboxPriorityPushes,
  notifyTriageResultsForAgent,
  PERSONAL_INBOX_PUSH_PREF_KEY,
} from '@/lib/personal-inbox-push'

const NOW = new Date('2026-12-30T09:00:00.000Z')

function inboxItem(overrides: Record<string, unknown> = {}) {
  return {
    id: 'inbox-1',
    title: '客户投诉邮件',
    priority: 'high',
    source: 'email',
    dueAt: null,
    createdAt: NOW,
    metadata: '{}',
    ...overrides,
  }
}

describe('personal inbox push notifications', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveAgentPushOwner.mockResolvedValue('user-1')
    mocks.hasSubscribedPushChannel.mockResolvedValue(true)
    mocks.dispatchPersonalPush.mockResolvedValue({ delivered: 1, failed: 0, skipped: 0 })
    mocks.prefFindUnique.mockResolvedValue(null)
    mocks.prefUpsert.mockResolvedValue({})
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.agentFindMany.mockResolvedValue([])
  })

  it('dispatches one aggregated inbox_priority push ranked by moonbit and records notified state', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      inboxItem({ id: 'inbox-u', title: '紧急故障', priority: 'urgent', source: 'webhook' }),
      inboxItem({ id: 'inbox-h', title: '客户投诉邮件', priority: 'high', source: 'email' }),
      inboxItem({
        id: 'inbox-archive',
        title: '广告邮件',
        priority: 'high',
        metadata: JSON.stringify({ triage: { actionType: 'archive' } }),
      }),
      inboxItem({ id: 'inbox-medium', title: '普通通知', priority: 'medium' }),
    ])

    const result = await notifyInboxPriorityForAgent('agent-1', NOW)

    expect(result).toEqual({ scanned: 4, alerted: 2, attempted: 1 })
    expect(mocks.hasSubscribedPushChannel).toHaveBeenCalledWith('user-1', 'inbox_priority')
    expect(mocks.dispatchPersonalPush).toHaveBeenCalledTimes(1)
    const [agentId, event, dedupeKey, payload, now] = mocks.dispatchPersonalPush.mock.calls[0]
    expect(agentId).toBe('agent-1')
    expect(event).toBe('inbox_priority')
    expect(dedupeKey).toMatch(/^inbox:[0-9a-f]{24}$/)
    expect(now).toBe(NOW)
    expect(payload).toEqual({
      kind: 'inbox_priority',
      count: 2,
      items: [
        expect.objectContaining({ id: 'inbox-u', priority: 'urgent', reason: 'urgent' }),
        expect.objectContaining({ id: 'inbox-h', priority: 'high', reason: 'high_priority' }),
      ],
    })

    expect(mocks.prefFindUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_key: { userId: 'user-1', key: PERSONAL_INBOX_PUSH_PREF_KEY } },
    }))
    expect(mocks.prefUpsert).toHaveBeenCalledTimes(1)
    const saved = JSON.parse(mocks.prefUpsert.mock.calls[0][0].update.value) as {
      notified: Record<string, { priority: string }>
    }
    expect(Object.keys(saved.notified).sort()).toEqual(['inbox-h', 'inbox-u'])
    expect(saved.notified['inbox-u'].priority).toBe('urgent')
  })

  it('skips already-notified items and re-notifies when priority escalates', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        notified: {
          'inbox-1': { priority: 'high', at: '2026-12-30T08:00:00.000Z' },
          'inbox-2': { priority: 'high', at: '2026-12-30T08:00:00.000Z' },
        },
      }),
    })
    mocks.inboxFindMany.mockResolvedValue([
      inboxItem({ id: 'inbox-1', priority: 'high' }),
      inboxItem({ id: 'inbox-2', priority: 'urgent', title: '升级投诉' }),
    ])

    const result = await notifyInboxPriorityForAgent('agent-1', NOW)

    expect(result).toEqual({ scanned: 2, alerted: 1, attempted: 1 })
    const payload = mocks.dispatchPersonalPush.mock.calls[0][3] as {
      count: number
      items: Array<{ id: string; reason: string }>
    }
    expect(payload.count).toBe(1)
    expect(payload.items[0]).toEqual(expect.objectContaining({ id: 'inbox-2', reason: 'urgent' }))
  })

  it('keeps items unmarked during quiet hours and skips scanning without a subscribed channel', async () => {
    mocks.dispatchPersonalPush.mockResolvedValueOnce({ delivered: 0, failed: 0, skipped: 1 })
    mocks.inboxFindMany.mockResolvedValue([inboxItem()])

    const quiet = await notifyInboxPriorityForAgent('agent-1', NOW)
    expect(quiet).toEqual({ scanned: 1, alerted: 1, attempted: 0 })
    expect(mocks.prefUpsert).not.toHaveBeenCalled()

    mocks.hasSubscribedPushChannel.mockResolvedValueOnce(false)
    mocks.inboxFindMany.mockClear()
    const unsubscribed = await notifyInboxPriorityForAgent('agent-1', NOW)
    expect(unsubscribed).toEqual({ scanned: 0, alerted: 0, attempted: 0 })
    expect(mocks.inboxFindMany).not.toHaveBeenCalled()
  })

  it('sweeps active personal agents and isolates per-agent failures', async () => {
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }, { id: 'agent-2' }])
    mocks.resolveAgentPushOwner
      .mockResolvedValueOnce('user-1')
      .mockRejectedValueOnce(new Error('db down'))
    mocks.inboxFindMany.mockResolvedValue([inboxItem()])

    const result = await notifyInboxPriorityPushes(NOW)

    expect(result).toEqual({ agents: 2, scanned: 1, alerted: 1, attempted: 1 })
  })

  it('notifies only actionable high priority triage results', async () => {
    const result = await notifyTriageResultsForAgent('agent-1', [
      { itemId: 'a', title: '低优先级', priority: 'medium', actionType: 'reply' },
      { itemId: 'b', title: '广告', priority: 'high', actionType: 'archive' },
      { itemId: 'c', title: '合同待确认', priority: 'urgent', actionType: 'task' },
      { itemId: 'd', title: '重复邮件', priority: 'urgent', actionType: 'task', duplicateOf: 'a' },
    ], NOW)

    expect(result).toEqual({ selected: 1, attempted: 1 })
    expect(mocks.hasSubscribedPushChannel).toHaveBeenCalledWith('user-1', 'triage_result')
    const [agentId, event, dedupeKey, payload, now] = mocks.dispatchPersonalPush.mock.calls[0]
    expect(agentId).toBe('agent-1')
    expect(event).toBe('triage_result')
    expect(dedupeKey).toMatch(/^triage:[0-9a-f]{24}$/)
    expect(now).toBe(NOW)
    expect(payload).toEqual({
      kind: 'triage_result',
      count: 1,
      items: [expect.objectContaining({
        itemId: 'c',
        title: '合同待确认',
        priority: 'urgent',
        actionType: 'task',
        reason: 'task_suggested',
      })],
    })
  })

  it('skips triage pushes when nothing is actionable or the channel is not subscribed', async () => {
    const lowOnly = await notifyTriageResultsForAgent('agent-1', [
      { itemId: 'a', priority: 'low', actionType: 'archive' },
      { itemId: 'b', priority: 'medium', actionType: 'reply' },
    ], NOW)
    expect(lowOnly).toEqual({ selected: 0, attempted: 0 })
    expect(mocks.dispatchPersonalPush).not.toHaveBeenCalled()

    mocks.hasSubscribedPushChannel.mockResolvedValueOnce(false)
    const unsubscribed = await notifyTriageResultsForAgent('agent-1', [
      { itemId: 'c', priority: 'urgent', actionType: 'reply' },
    ], NOW)
    expect(unsubscribed).toEqual({ selected: 0, attempted: 0 })
    expect(mocks.dispatchPersonalPush).not.toHaveBeenCalled()
  })
})
