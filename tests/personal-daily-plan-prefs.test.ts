import { describe, expect, it } from 'vitest'
import {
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
})
