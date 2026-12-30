import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    userPreference: {
      findUnique: mocks.findUnique,
      upsert: mocks.upsert,
    },
  },
}))

import {
  ACTION_STATES_PREF_KEY,
  clearPersonalActionSnooze,
  listActiveActionStates,
  normalizeActionStatesPayload,
  parseActionStates,
  snoozePersonalAction,
} from '@/lib/personal-action-states'

const now = new Date('2026-12-30T09:00:00.000Z')

function state(overrides: Record<string, unknown> = {}) {
  return {
    agentId: 'agent-1',
    key: 'daily_plan:2026-12-30',
    snoozedUntil: '2026-12-30T12:00:00.000Z',
    updatedAt: '2026-12-30T09:00:00.000Z',
    ...overrides,
  }
}

describe('personal action states', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.findUnique.mockResolvedValue(null)
    mocks.upsert.mockResolvedValue({})
  })

  it('parses states and drops malformed entries', () => {
    expect(parseActionStates('not-json')).toEqual([])
    expect(parseActionStates('{}')).toEqual([])
    expect(parseActionStates(JSON.stringify([
      state(),
      { agentId: 'agent-1', key: 'missing-until' },
      state({ key: '', snoozedUntil: '2026-12-30T12:00:00.000Z' }),
      state({ key: 'bad-date', snoozedUntil: 'later' }),
      null,
    ]))).toEqual([state()])
  })

  it('normalizes imported states by dropping expired and duplicate entries', () => {
    expect(normalizeActionStatesPayload('not-array', now)).toEqual([])
    expect(normalizeActionStatesPayload([
      state({ key: 'expired', snoozedUntil: '2026-12-30T08:00:00.000Z' }),
      state({ key: 'active', snoozedUntil: '2026-12-30T10:00:00.000Z' }),
      state({ key: 'active', snoozedUntil: '2026-12-30T15:00:00.000Z' }),
      null,
    ], now)).toEqual([
      state({ key: 'active', snoozedUntil: '2026-12-30T15:00:00.000Z' }),
    ])
  })

  it('lists only active states for the requested agent', async () => {
    mocks.findUnique.mockResolvedValue({
      value: JSON.stringify([
        state({ key: 'expired', snoozedUntil: '2026-12-30T08:00:00.000Z' }),
        state({ key: 'other-agent', agentId: 'agent-2' }),
        state({ key: 'active-key' }),
        state({ key: 'active-key', snoozedUntil: '2026-12-30T15:00:00.000Z' }),
      ]),
    })

    const active = await listActiveActionStates('user-1', 'agent-1', now)

    expect(active).toEqual([
      state({ key: 'active-key', snoozedUntil: '2026-12-30T15:00:00.000Z' }),
    ])
    expect(mocks.findUnique).toHaveBeenCalledWith({
      where: { userId_key: { userId: 'user-1', key: ACTION_STATES_PREF_KEY } },
      select: { value: true },
    })
    expect(await listActiveActionStates('', 'agent-1', now)).toEqual([])
  })

  it('snoozes an action, replacing previous state and clamping hours', async () => {
    mocks.findUnique.mockResolvedValue({
      value: JSON.stringify([
        state({ key: 'expired', snoozedUntil: '2026-12-30T08:00:00.000Z' }),
        state({ key: 'daily_plan:2026-12-30', snoozedUntil: '2026-12-30T10:00:00.000Z' }),
        state({ key: 'goal_confirm:g1' }),
      ]),
    })

    const result = await snoozePersonalAction('user-1', 'agent-1', 'daily_plan:2026-12-30', 999, now)

    expect(result).toEqual({
      key: 'daily_plan:2026-12-30',
      snoozedUntil: '2027-01-06T09:00:00.000Z',
    })
    const stored = JSON.parse(mocks.upsert.mock.calls[0][0].update.value)
    expect(stored).toEqual([
      state({ key: 'goal_confirm:g1' }),
      state({
        key: 'daily_plan:2026-12-30',
        snoozedUntil: '2027-01-06T09:00:00.000Z',
        updatedAt: now.toISOString(),
      }),
    ])

    await snoozePersonalAction('user-1', 'agent-1', 'daily_plan:2026-12-30', 0, now)
    const clamped = JSON.parse(mocks.upsert.mock.calls[1][0].update.value)
    expect(clamped[clamped.length - 1].snoozedUntil).toBe('2026-12-30T10:00:00.000Z')
    expect(await snoozePersonalAction('', 'agent-1', 'key', 1, now)).toBeNull()
  })

  it('clears a snooze and reports whether anything changed', async () => {
    mocks.findUnique.mockResolvedValue({
      value: JSON.stringify([
        state({ key: 'daily_plan:2026-12-30' }),
        state({ key: 'goal_confirm:g1' }),
      ]),
    })

    expect(await clearPersonalActionSnooze('user-1', 'agent-1', 'daily_plan:2026-12-30', now)).toBe(true)
    const stored = JSON.parse(mocks.upsert.mock.calls[0][0].update.value)
    expect(stored).toEqual([state({ key: 'goal_confirm:g1' })])

    mocks.upsert.mockClear()
    expect(await clearPersonalActionSnooze('user-1', 'agent-1', 'missing', now)).toBe(false)
    expect(mocks.upsert).not.toHaveBeenCalled()
  })
})
