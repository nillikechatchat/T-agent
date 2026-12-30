import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  agentFindMany: vi.fn(),
  prefFindUnique: vi.fn(),
  inboxFindMany: vi.fn(),
  inboxUpdate: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: {
      findUnique: mocks.agentFindUnique,
      findMany: mocks.agentFindMany,
    },
    userPreference: { findUnique: mocks.prefFindUnique },
    personalInboxItem: {
      findMany: mocks.inboxFindMany,
      update: mocks.inboxUpdate,
    },
  },
}))

import {
  applyTriageRules,
  applyTriageRulesForAgents,
  normalizeTriageRules,
} from '@/lib/personal-triage-rules'

describe('personal triage rules', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }])
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        enabled: true,
        rules: [
          { id: 'rule-1', enabled: true, source: 'email', priority: 'low', action: 'archive', snoozeHours: 24 },
        ],
      }),
    })
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.inboxUpdate.mockResolvedValue({ id: 'inbox-1' })
  })

  it('normalizes rules to safe actions and requires a matcher', () => {
    const config = normalizeTriageRules({
      enabled: true,
      rules: [
        { source: '', priority: '', action: 'archive' },
        { id: 'email-rule', source: 'email', priority: '', action: 'delete', snoozeHours: 9999 },
        { source: 'unknown', priority: 'critical', action: 'archive' },
        { source: 'calendar', priority: 'high', action: 'snooze', snoozeHours: 0, enabled: false },
      ],
    })

    expect(config).toEqual({
      enabled: true,
      rules: [
        {
          id: 'email-rule',
          enabled: true,
          source: 'email',
          priority: '',
          action: 'snooze',
          snoozeHours: 720,
        },
        {
          id: 'rule-4',
          enabled: false,
          source: 'calendar',
          priority: 'high',
          action: 'snooze',
          snoozeHours: 1,
        },
      ],
    })
  })

  it('applies the first matching archive rule and records rule metadata', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      {
        id: 'inbox-email-low',
        source: 'email',
        priority: 'low',
        status: 'unread',
        metadata: '{}',
      },
      {
        id: 'inbox-email-high',
        source: 'email',
        priority: 'high',
        status: 'unread',
        metadata: '{}',
      },
      {
        id: 'inbox-matrix-low',
        source: 'matrix',
        priority: 'low',
        status: 'reading',
        metadata: '{}',
      },
    ])

    const result = await applyTriageRules('agent-1', new Date('2026-12-30T10:00:00.000Z'))

    expect(result).toEqual({ scanned: 3, archived: 1, snoozed: 0, skips: 2 })
    expect(mocks.inboxFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId: 'agent-1', status: { in: ['unread', 'reading'] } },
    }))
    expect(mocks.inboxUpdate).toHaveBeenCalledOnce()
    expect(mocks.inboxUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'inbox-email-low' },
      data: expect.objectContaining({
        status: 'archived',
        snoozedUntil: null,
        metadata: expect.stringContaining('"ruleId":"rule-1"'),
      }),
    }))
  })

  it('snoozes unmatched-priority items for the configured duration', async () => {
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        enabled: true,
        rules: [
          { id: 'urgent-rule', source: '', priority: 'urgent', action: 'snooze', snoozeHours: 72 },
        ],
      }),
    })
    mocks.inboxFindMany.mockResolvedValue([
      { id: 'inbox-urgent', source: 'matrix', priority: 'urgent', status: 'unread', metadata: '{}' },
    ])
    const now = new Date('2026-12-30T10:00:00.000Z')

    const result = await applyTriageRules('agent-1', now)

    expect(result).toEqual({ scanned: 1, archived: 0, snoozed: 1, skips: 0 })
    const call = mocks.inboxUpdate.mock.calls[0][0]
    expect(call.data.status).toBe('snoozed')
    expect(call.data.snoozedUntil).toEqual(new Date(now.getTime() + 72 * 3_600_000))
  })

  it('does nothing when rules are disabled', async () => {
    mocks.prefFindUnique.mockResolvedValue({ value: JSON.stringify({ enabled: false, rules: [] }) })
    const result = await applyTriageRules('agent-1')
    expect(result).toEqual({ scanned: 0, archived: 0, snoozed: 0, skips: 0 })
    expect(mocks.inboxFindMany).not.toHaveBeenCalled()
  })

  it('applies rules for active personal agents and aggregates counts', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      { id: 'inbox-1', source: 'email', priority: 'low', status: 'unread', metadata: '{}' },
    ])
    const result = await applyTriageRulesForAgents(new Date('2026-12-30T10:00:00.000Z'))
    expect(mocks.agentFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { type: 'personal', status: 'active' },
    }))
    expect(result).toEqual({ agents: 1, archived: 1, snoozed: 0 })
  })
})
