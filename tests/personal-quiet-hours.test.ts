import { describe, expect, it } from 'vitest'
import {
  isQuietHours,
  normalizeQuietHours,
  parseQuietHours,
  quietHoursResumeAt,
} from '@/lib/personal-quiet-hours'

describe('personal quiet hours', () => {
  it('normalizes missing or invalid values to safe defaults', () => {
    expect(normalizeQuietHours(undefined)).toEqual({
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: '',
    })
    expect(normalizeQuietHours({ enabled: true, start: '25:00', end: '07:00' })).toEqual({
      enabled: true,
      start: '22:00',
      end: '07:00',
      timezone: '',
    })
  })

  it('parses stored JSON and falls back on malformed input', () => {
    expect(parseQuietHours('{"enabled":true,"start":"23:00","end":"06:30"}')).toEqual({
      enabled: true,
      start: '23:00',
      end: '06:30',
      timezone: '',
    })
    expect(parseQuietHours('not-json')).toEqual({
      enabled: false,
      start: '22:00',
      end: '07:00',
      timezone: '',
    })
  })

  it('detects same-day and cross-midnight windows', () => {
    const sameDay = { enabled: true, start: '13:00', end: '15:00', timezone: '' }
    expect(isQuietHours(new Date(2026, 11, 30, 14, 0), sameDay)).toBe(true)
    expect(isQuietHours(new Date(2026, 11, 30, 16, 0), sameDay)).toBe(false)

    const crossMidnight = { enabled: true, start: '22:00', end: '07:00', timezone: '' }
    expect(isQuietHours(new Date(2026, 11, 30, 23, 30), crossMidnight)).toBe(true)
    expect(isQuietHours(new Date(2026, 11, 31, 6, 30), crossMidnight)).toBe(true)
    expect(isQuietHours(new Date(2026, 11, 31, 8, 0), crossMidnight)).toBe(false)
  })

  it('does nothing when disabled or when the window is empty', () => {
    expect(isQuietHours(new Date(2026, 11, 30, 23, 0), {
      enabled: false, start: '22:00', end: '07:00', timezone: '',
    })).toBe(false)
    expect(isQuietHours(new Date(2026, 11, 30, 23, 0), {
      enabled: true, start: '07:00', end: '07:00', timezone: '',
    })).toBe(false)
  })

  it('computes the resume time after the quiet window', () => {
    const resume = quietHoursResumeAt(new Date(2026, 11, 30, 23, 30), {
      enabled: true, start: '22:00', end: '07:00', timezone: '',
    })
    expect(resume.getDate()).toBe(31)
    expect(resume.getHours()).toBe(7)
    expect(resume.getMinutes()).toBe(0)
  })
})
