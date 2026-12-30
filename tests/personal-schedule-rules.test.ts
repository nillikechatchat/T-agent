import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  agentFindMany: vi.fn(),
  userPrefFindUnique: vi.fn(),
  userPrefUpsert: vi.fn(),
  taskFindMany: vi.fn(),
  buildPersonalSchedule: vi.fn(),
  acceptScheduleBlock: vi.fn(),
  resolveAgentQuietHours: vi.fn(),
  isQuietHours: vi.fn(),
  saveScheduleMutes: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: mocks.agentFindUnique, findMany: mocks.agentFindMany },
    userPreference: { findUnique: mocks.userPrefFindUnique, upsert: mocks.userPrefUpsert },
    task: { findMany: mocks.taskFindMany },
  },
}))
vi.mock('@/lib/personal-schedule', () => ({
  buildPersonalSchedule: mocks.buildPersonalSchedule,
  acceptScheduleBlock: mocks.acceptScheduleBlock,
}))
vi.mock('@/lib/personal-quiet-hours', () => ({
  resolveAgentQuietHours: mocks.resolveAgentQuietHours,
  isQuietHours: mocks.isQuietHours,
}))
vi.mock('@/lib/personal-schedule-mutes', () => ({
  saveScheduleMutes: mocks.saveScheduleMutes,
}))

import {
  applyScheduleRules,
  applyScheduleRulesForAgents,
  normalizeScheduleRules,
  parseScheduleRules,
} from '@/lib/personal-schedule-rules'

function focusBlock(overrides: Record<string, unknown> = {}) {
  return {
    id: 'focus:goal-1:step-1',
    kind: 'focus',
    title: '盘点资料',
    goalId: 'goal-1',
    stepId: 'step-1',
    priority: 'high',
    startAt: '2026-12-30T09:00:00.000Z',
    endAt: '2026-12-30T09:50:00.000Z',
    suggestion: true,
    ...overrides,
  }
}

function plan(blocks: Array<Record<string, unknown>>) {
  return { blocks }
}

const baseConfig = {
  enabled: true,
  autoAccept: true,
  minPriority: 'high',
  maxPerRun: 2,
  snoozeLowPriority: false,
  snoozeHours: 24,
}

describe('personal schedule rules', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }])
    mocks.userPrefFindUnique.mockResolvedValue({ value: JSON.stringify(baseConfig) })
    mocks.userPrefUpsert.mockResolvedValue({})
    mocks.taskFindMany.mockResolvedValue([])
    mocks.resolveAgentQuietHours.mockResolvedValue({ enabled: false, start: '22:00', end: '07:00', timezone: '' })
    mocks.isQuietHours.mockReturnValue(false)
    mocks.saveScheduleMutes.mockImplementation(async (_userId, _agentId, entries) => entries.length)
    mocks.acceptScheduleBlock.mockResolvedValue({ ok: true, task: { id: 'task-1' }, reused: false })
    mocks.buildPersonalSchedule.mockResolvedValue(plan([focusBlock()]))
  })

  it('normalizes config with safe defaults and bounded numbers', () => {
    expect(normalizeScheduleRules(undefined)).toEqual({
      enabled: false,
      autoAccept: false,
      minPriority: 'high',
      maxPerRun: 2,
      snoozeLowPriority: false,
      snoozeHours: 24,
    })
    expect(normalizeScheduleRules({
      enabled: true,
      autoAccept: true,
      minPriority: 'bogus',
      maxPerRun: 99,
      snoozeLowPriority: true,
      snoozeHours: 0,
    })).toEqual({
      enabled: true,
      autoAccept: true,
      minPriority: 'high',
      maxPerRun: 10,
      snoozeLowPriority: true,
      snoozeHours: 1,
    })
    expect(parseScheduleRules('bad-json')).toEqual(normalizeScheduleRules(undefined))
    expect(parseScheduleRules('{"enabled":true,"minPriority":"low"}').minPriority).toBe('low')
  })

  it('does nothing when disabled and not forced', async () => {
    mocks.userPrefFindUnique.mockResolvedValue({ value: JSON.stringify({ ...baseConfig, enabled: false }) })
    const result = await applyScheduleRules('agent-1', new Date())
    expect(result).toEqual({
      scanned: 0, accepted: 0, reused: 0, snoozed: 0, skipped: 0, skippedForQuietHours: false,
    })
    expect(mocks.buildPersonalSchedule).not.toHaveBeenCalled()
  })

  it('skips automatic runs during quiet hours', async () => {
    mocks.isQuietHours.mockReturnValue(true)
    const result = await applyScheduleRules('agent-1', new Date())
    expect(result.skippedForQuietHours).toBe(true)
    expect(mocks.buildPersonalSchedule).not.toHaveBeenCalled()
  })

  it('forces execution outside quiet hours but still applies rule content', async () => {
    mocks.isQuietHours.mockReturnValue(true)
    const result = await applyScheduleRules('agent-1', new Date(), { force: true })
    expect(result.accepted).toBe(1)
    expect(result.skippedForQuietHours).toBe(false)
    expect(mocks.isQuietHours).not.toHaveBeenCalled()
  })

  it('auto-accepts matching priority blocks up to maxPerRun and counts outcomes', async () => {
    mocks.buildPersonalSchedule.mockResolvedValue(plan([
      focusBlock({ id: 'f1', goalId: 'g1', stepId: 's1', priority: 'medium' }),
      focusBlock({ id: 'f2', goalId: 'g2', stepId: 's2', priority: 'urgent', startAt: '2026-12-30T10:00:00.000Z' }),
      focusBlock({ id: 'f3', goalId: 'g3', stepId: 's3', priority: 'high', startAt: '2026-12-30T11:00:00.000Z' }),
      focusBlock({ id: 'f4', goalId: 'g4', stepId: 's4', priority: 'high', startAt: '2026-12-30T12:00:00.000Z' }),
    ]))
    mocks.acceptScheduleBlock
      .mockResolvedValueOnce({ ok: true, task: { id: 't1' }, reused: false })
      .mockResolvedValueOnce({ ok: true, task: { id: 't2' }, reused: true })

    const result = await applyScheduleRules('agent-1', new Date('2026-12-30T08:00:00.000Z'))

    expect(result.scanned).toBe(4)
    expect(result.accepted).toBe(1)
    expect(result.reused).toBe(1)
    expect(mocks.acceptScheduleBlock).toHaveBeenCalledTimes(2)
    expect(mocks.acceptScheduleBlock.mock.calls[0][1]).toEqual(expect.objectContaining({
      goalId: 'g2', stepId: 's2',
    }))
    expect(mocks.acceptScheduleBlock.mock.calls[1][1]).toEqual(expect.objectContaining({
      goalId: 'g3', stepId: 's3',
    }))
  })

  it('skips steps that already have an open schedule-block task', async () => {
    mocks.buildPersonalSchedule.mockResolvedValue(plan([
      focusBlock({ goalId: 'g1', stepId: 's1' }),
      focusBlock({ id: 'f2', goalId: 'g2', stepId: 's2', startAt: '2026-12-30T10:00:00.000Z' }),
    ]))
    mocks.taskFindMany.mockResolvedValue([
      { description: '专注时间块\n[schedule-block:g1:s1:2026-12-30T09:00:00.000Z]' },
    ])

    const result = await applyScheduleRules('agent-1', new Date('2026-12-30T08:00:00.000Z'))

    expect(mocks.acceptScheduleBlock).toHaveBeenCalledTimes(1)
    expect(mocks.acceptScheduleBlock.mock.calls[0][1]).toEqual(expect.objectContaining({
      goalId: 'g2', stepId: 's2',
    }))
    expect(result.accepted).toBe(1)
  })

  it('mutes low priority blocks for the configured number of hours', async () => {
    mocks.userPrefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        ...baseConfig,
        autoAccept: false,
        snoozeLowPriority: true,
        snoozeHours: 12,
      }),
    })
    mocks.buildPersonalSchedule.mockResolvedValue(plan([
      focusBlock({ goalId: 'low-1', stepId: 'step-1', priority: 'low' }),
      focusBlock({ id: 'f2', goalId: 'high-1', stepId: 'step-2', priority: 'high' }),
    ]))
    const now = new Date('2026-12-30T08:00:00.000Z')

    const result = await applyScheduleRules('agent-1', now)

    expect(result.snoozed).toBe(1)
    expect(mocks.acceptScheduleBlock).not.toHaveBeenCalled()
    expect(mocks.saveScheduleMutes).toHaveBeenCalledWith(
      'user-1',
      'agent-1',
      [{
        goalId: 'low-1',
        stepId: 'step-1',
        until: new Date(now.getTime() + 12 * 3_600_000).toISOString(),
      }],
      now
    )
  })

  it('aggregates results across active agents and isolates failures', async () => {
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }, { id: 'agent-2' }])
    mocks.buildPersonalSchedule
      .mockResolvedValueOnce(plan([focusBlock()]))
      .mockRejectedValueOnce(new Error('boom'))

    const result = await applyScheduleRulesForAgents(new Date('2026-12-30T08:00:00.000Z'))

    expect(result).toEqual({ agents: 2, accepted: 1, snoozed: 0 })
  })
})
