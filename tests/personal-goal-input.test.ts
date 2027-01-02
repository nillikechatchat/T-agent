import { describe, expect, it } from 'vitest'
import { parsePersonalGoalBody, PERSONAL_GOAL_FIELD_LIMITS } from '@/lib/personal-goal-input'

const LEVELS = ['suggest', 'confirm', 'autonomous']

function body(overrides: Record<string, unknown> = {}) {
  return { title: '完成商业化上线', ...overrides }
}

describe('personal goal input bounds', () => {
  it('accepts a valid goal payload', () => {
    const result = parsePersonalGoalBody(body({ autonomyLevel: 'confirm', priority: 'high' }), LEVELS)
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.title).toBe('完成商业化上线')
      expect(result.value.priority).toBe('high')
      expect(result.value.deadline).toBeNull()
    }
  })

  it('rejects oversized text fields', () => {
    expect(parsePersonalGoalBody(body({ title: 'x'.repeat(PERSONAL_GOAL_FIELD_LIMITS.title + 1) }), LEVELS).ok).toBe(false)
    expect(parsePersonalGoalBody(body({ description: 'x'.repeat(PERSONAL_GOAL_FIELD_LIMITS.description + 1) }), LEVELS).ok).toBe(false)
    expect(parsePersonalGoalBody(body({ successCriteria: 'x'.repeat(PERSONAL_GOAL_FIELD_LIMITS.successCriteria + 1) }), LEVELS).ok).toBe(false)
  })

  it('rejects oversized step lists and long step text', () => {
    const steps = Array.from({ length: 21 }, () => ({ title: 'step' }))
    expect(parsePersonalGoalBody(body({ steps }), LEVELS).ok).toBe(false)
    expect(parsePersonalGoalBody(body({ steps: [{ title: 'x'.repeat(PERSONAL_GOAL_FIELD_LIMITS.stepTitle + 1) }] }), LEVELS).ok).toBe(false)
    expect(parsePersonalGoalBody(body({ steps: [{ title: 'ok', description: 'x'.repeat(PERSONAL_GOAL_FIELD_LIMITS.stepDescription + 1) }] }), LEVELS).ok).toBe(false)
  })

  it('falls back to safe defaults for unknown enums and rejects invalid deadline', () => {
    const result = parsePersonalGoalBody(body({ autonomyLevel: 'yolo', priority: 'nope', deadline: 'not-a-date' }), LEVELS)
    expect(result.ok).toBe(false)
    const valid = parsePersonalGoalBody(body({ autonomyLevel: 'yolo', priority: 'nope' }), LEVELS)
    expect(valid.ok).toBe(true)
    if (valid.ok) {
      expect(valid.value.autonomyLevel).toBe('confirm')
      expect(valid.value.priority).toBe('medium')
    }
  })
})
