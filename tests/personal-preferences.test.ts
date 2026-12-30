import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  prefFindMany: vi.fn(),
  prefUpsert: vi.fn(),
  agentFindMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    userPreference: { findMany: mocks.prefFindMany, upsert: mocks.prefUpsert },
    agent: { findMany: mocks.agentFindMany },
  },
}))

import {
  exportPersonalPreferences,
  importPersonalPreferences,
  normalizePersonalPreferencesPayload,
  PERSONAL_PREFERENCE_KEYS,
} from '@/lib/personal-preferences'

const NOW = new Date('2026-12-30T09:00:00.000Z')

describe('personal preferences sync', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.prefFindMany.mockResolvedValue([])
    mocks.prefUpsert.mockResolvedValue({})
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }])
  })

  it('rejects non-object payloads and ignores unknown fields', () => {
    expect(normalizePersonalPreferencesPayload(null)).toBeNull()
    expect(normalizePersonalPreferencesPayload([])).toBeNull()
    expect(normalizePersonalPreferencesPayload('x')).toBeNull()
    expect(normalizePersonalPreferencesPayload({ unknown: 1, another: true })).toEqual({})
  })

  it('normalizes each known field with safe fallbacks', () => {
    const payload = normalizePersonalPreferencesPayload({
      quietHours: { enabled: true, start: '23:00', end: '07:00' },
      triageRules: { enabled: true, rules: [{ source: 'email', action: 'snooze', snoozeHours: 9999 }] },
      dailyPlan: { enabled: false, start: '14:00', end: '09:00', focusMinutes: 500, density: 'huge' },
      scheduleRules: { enabled: true, minPriority: 'low', maxPerRun: 99 },
      scheduleMutes: [
        { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
        { agentId: 'agent-1' },
      ],
    })
    expect(payload?.quietHours).toEqual({ enabled: true, start: '23:00', end: '07:00', timezone: '' })
    expect(payload?.triageRules?.rules).toHaveLength(1)
    expect(payload?.triageRules?.rules[0].snoozeHours).toBe(720)
    expect(payload?.dailyPlan).toEqual(expect.objectContaining({
      enabled: false, start: '07:30', end: '11:00', focusMinutes: 90, density: 'standard',
    }))
    expect(payload?.scheduleRules).toEqual(expect.objectContaining({ maxPerRun: 10, minPriority: 'low' }))
    expect(payload?.scheduleMutes).toEqual([
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
    ])
  })

  it('exports stored preferences with defaults for missing keys', async () => {
    mocks.prefFindMany.mockResolvedValue([
      { key: 'personal.quietHours', value: JSON.stringify({ enabled: true, start: '22:30', end: '06:30' }) },
      { key: 'personal.dailyPlan', value: JSON.stringify({ density: 'concise', focusMinutes: 30 }) },
    ])

    const exported = await exportPersonalPreferences('user-1', NOW)

    expect(mocks.prefFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: 'user-1', key: { in: [...PERSONAL_PREFERENCE_KEYS] } },
    }))
    expect(exported.version).toBe(1)
    expect(exported.exportedAt).toBe(NOW.toISOString())
    expect(exported.preferences.quietHours).toEqual({
      enabled: true, start: '22:30', end: '06:30', timezone: '',
    })
    expect(exported.preferences.dailyPlan).toEqual(expect.objectContaining({
      density: 'concise', focusMinutes: 30,
    }))
    expect(exported.preferences.triageRules).toEqual({ enabled: false, rules: [] })
    expect(exported.preferences.scheduleRules).toEqual(expect.objectContaining({ enabled: false }))
    expect(exported.preferences.scheduleMutes).toEqual([])
  })

  it('exports empty preferences without a user id', async () => {
    const exported = await exportPersonalPreferences('', NOW)
    expect(mocks.prefFindMany).not.toHaveBeenCalled()
    expect(exported.preferences.quietHours.enabled).toBe(false)
  })

  it('imports provided keys without touching missing ones', async () => {
    const result = await importPersonalPreferences('user-1', {
      quietHours: { enabled: true, start: '22:00', end: '07:00', timezone: 'Asia/Shanghai' },
      dailyPlan: { enabled: true, start: '08:00', end: '10:00', focusMinutes: 40, density: 'concise' },
    }, NOW)

    expect(result).toEqual({ imported: ['personal.quietHours', 'personal.dailyPlan'], skipped: [] })
    expect(mocks.prefUpsert).toHaveBeenCalledTimes(2)
    const first = mocks.prefUpsert.mock.calls[0][0]
    expect(first.where).toEqual({ userId_key: { userId: 'user-1', key: 'personal.quietHours' } })
    expect(JSON.parse(first.create.value)).toEqual({
      enabled: true, start: '22:00', end: '07:00', timezone: 'Asia/Shanghai',
    })
    expect(mocks.prefUpsert.mock.calls[1][0].where.userId_key.key).toBe('personal.dailyPlan')
  })

  it('filters mute imports to owned agents and drops expired entries', async () => {
    mocks.agentFindMany.mockResolvedValue([{ id: 'agent-1' }])
    const result = await importPersonalPreferences('user-1', {
      scheduleMutes: [
        { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
        { agentId: 'agent-1', goalId: 'g2', stepId: 's2', until: '2026-12-29T00:00:00.000Z' },
        { agentId: 'agent-2', goalId: 'g3', stepId: 's3', until: '2026-12-31T00:00:00.000Z' },
      ],
    }, NOW)

    expect(mocks.agentFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ createdBy: 'user-1' }),
    }))
    expect(result.skipped).toEqual(['agent-2'])
    const write = mocks.prefUpsert.mock.calls[0][0]
    expect(write.where.userId_key.key).toBe('personal.scheduleMutes')
    expect(JSON.parse(write.create.value)).toEqual([
      { agentId: 'agent-1', goalId: 'g1', stepId: 's1', until: '2026-12-31T00:00:00.000Z' },
    ])
  })

  it('clears mutes when an explicit empty list is imported', async () => {
    const result = await importPersonalPreferences('user-1', { scheduleMutes: [] }, NOW)
    expect(result.imported).toEqual(['personal.scheduleMutes'])
    expect(JSON.parse(mocks.prefUpsert.mock.calls[0][0].create.value)).toEqual([])
    expect(mocks.agentFindMany).not.toHaveBeenCalled()
  })
})
