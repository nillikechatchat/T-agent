import { describe, expect, it, vi } from 'vitest'
import {
  adaptDailyPlanConfig,
  clockToMinutes,
  DEFAULT_DAILY_PLAN_CONFIG,
  normalizeDailyPlanConfig,
  parseDailyPlanConfig,
} from '@/lib/personal-daily-plan-prefs'

describe('personal daily plan preferences', () => {
  it('falls back to safe defaults for missing or malformed values', () => {
    expect(normalizeDailyPlanConfig(undefined)).toEqual(DEFAULT_DAILY_PLAN_CONFIG)
    expect(normalizeDailyPlanConfig({
      enabled: true,
      start: '25:00',
      end: 'not-a-time',
      focusMinutes: 'lots',
      density: 'huge',
    })).toEqual(DEFAULT_DAILY_PLAN_CONFIG)
  })

  it('rejects inverted or empty delivery windows', () => {
    expect(normalizeDailyPlanConfig({ start: '14:00', end: '09:00' })).toEqual(
      expect.objectContaining({ start: '07:30', end: '11:00' })
    )
    expect(normalizeDailyPlanConfig({ start: '09:00', end: '09:00' })).toEqual(
      expect.objectContaining({ start: '07:30', end: '11:00' })
    )
  })

  it('clamps focus minutes and whitelists density', () => {
    expect(normalizeDailyPlanConfig({ focusMinutes: 5, density: 'detailed' })).toEqual(
      expect.objectContaining({ focusMinutes: 20, density: 'detailed' })
    )
    expect(normalizeDailyPlanConfig({ focusMinutes: 500, density: 'concise' })).toEqual(
      expect.objectContaining({ focusMinutes: 90, density: 'concise' })
    )
    expect(normalizeDailyPlanConfig({ density: 'weird' }).density).toBe('standard')
  })

  it('parses stored JSON and handles explicit disable', () => {
    expect(parseDailyPlanConfig(JSON.stringify({
      enabled: false,
      start: '08:15',
      end: '10:45',
      focusMinutes: 35,
      density: 'concise',
    }))).toEqual({
      enabled: false,
      start: '08:15',
      end: '10:45',
      focusMinutes: 35,
      density: 'concise',
    })
    expect(parseDailyPlanConfig('not-json')).toEqual(DEFAULT_DAILY_PLAN_CONFIG)
    expect(parseDailyPlanConfig(null)).toEqual(DEFAULT_DAILY_PLAN_CONFIG)
  })

  it('converts clock strings to minutes of day', () => {
    expect(clockToMinutes('07:30')).toBe(450)
    expect(clockToMinutes('00:00')).toBe(0)
    expect(clockToMinutes('23:59')).toBe(1439)
  })

  it('steps density and focus down after repeated skips without leaving bounds', () => {
    const base = { ...DEFAULT_DAILY_PLAN_CONFIG, density: 'detailed' as const, focusMinutes: 30 }
    const adapted = adaptDailyPlanConfig(base, ['skip', 'skip', 'done'])
    expect(adapted).toEqual({
      density: 'standard',
      focusMinutes: 20,
      applied: true,
      doneCount: 1,
      skipCount: 2,
      reason: 'skip_streak',
    })

    const atFloor = adaptDailyPlanConfig(
      { ...base, density: 'concise', focusMinutes: 20 },
      ['skip', 'skip']
    )
    expect(atFloor.density).toBe('concise')
    expect(atFloor.focusMinutes).toBe(20)
  })

  it('steps density and focus up after repeated completions without exceeding bounds', () => {
    const base = { ...DEFAULT_DAILY_PLAN_CONFIG, density: 'concise' as const, focusMinutes: 85 }
    const adapted = adaptDailyPlanConfig(base, ['done', 'done', 'skip'])
    expect(adapted).toEqual({
      density: 'standard',
      focusMinutes: 90,
      applied: true,
      doneCount: 2,
      skipCount: 1,
      reason: 'done_streak',
    })

    const atCeiling = adaptDailyPlanConfig(
      { ...base, density: 'detailed', focusMinutes: 90 },
      ['done', 'done']
    )
    expect(atCeiling.density).toBe('detailed')
    expect(atCeiling.focusMinutes).toBe(90)
  })

  it('leaves settings unchanged when feedback is mixed or too sparse', () => {
    const base = { ...DEFAULT_DAILY_PLAN_CONFIG, density: 'standard' as const, focusMinutes: 50 }
    expect(adaptDailyPlanConfig(base, [])).toEqual({
      density: 'standard',
      focusMinutes: 50,
      applied: false,
      doneCount: 0,
      skipCount: 0,
      reason: 'balanced',
    })
    expect(adaptDailyPlanConfig(base, ['skip', 'done']).applied).toBe(false)
    expect(adaptDailyPlanConfig(base, ['done']).applied).toBe(false)
  })

  it('delegates the adaptation decision to the MoonBit component', async () => {
    const runtime = await import('@/lib/constraint/moonbit-runtime')
    const spy = vi.spyOn(runtime, 'adaptPersonalDailyPlanWithMoonBit')
    const base = { ...DEFAULT_DAILY_PLAN_CONFIG, density: 'standard' as const, focusMinutes: 50 }

    const adapted = adaptDailyPlanConfig(base, ['skip', 'skip', 'skip', 'done', 'done', 'skip'])

    expect(spy).toHaveBeenCalledWith({
      density: 'standard',
      focusMinutes: 50,
      doneCount: 2,
      skipCount: 3,
    })
    expect(adapted).toEqual({
      density: 'concise',
      focusMinutes: 40,
      applied: true,
      doneCount: 2,
      skipCount: 3,
      reason: 'skip_streak',
    })
    spy.mockRestore()
  })
})
