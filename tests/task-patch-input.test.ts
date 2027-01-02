import { describe, expect, it } from 'vitest'
import { parseTaskPatch, TASK_FIELD_LIMITS } from '@/lib/task-input'

describe('task patch input bounds', () => {
  it('accepts a well-formed partial patch', () => {
    const result = parseTaskPatch({
      title: '  写周报  ',
      status: 'running',
      progress: 42.8,
      scheduleEnabled: true,
      scheduleType: 'interval',
      intervalMinutes: 15,
      result: 'ok',
    })
    expect(result.ok).toBe(true)
    if (result.ok) {
      expect(result.value.title).toBe('写周报')
      expect(result.value.progress).toBe(42)
      expect(result.value.intervalMinutes).toBe(15)
      expect(result.value.scheduleEnabled).toBe(true)
    }
  })

  it.each([
    ['title', 'x'.repeat(TASK_FIELD_LIMITS.title + 1)],
    ['description', 'x'.repeat(TASK_FIELD_LIMITS.description + 1)],
    ['prompt', 'x'.repeat(TASK_FIELD_LIMITS.prompt + 1)],
    ['cronExpression', 'x'.repeat(TASK_FIELD_LIMITS.cronExpression + 1)],
    ['result', 'x'.repeat(TASK_FIELD_LIMITS.result + 1)],
  ])('rejects oversized %s', (field, value) => {
    const result = parseTaskPatch({ [field]: value })
    expect(result.ok).toBe(false)
  })

  it('rejects invalid enums, types, and numeric ranges', () => {
    expect(parseTaskPatch({ status: 'hacked' }).ok).toBe(false)
    expect(parseTaskPatch({ priority: 'urgent!' }).ok).toBe(false)
    expect(parseTaskPatch({ scheduleType: 'every' }).ok).toBe(false)
    expect(parseTaskPatch({ scheduleEnabled: 'true' }).ok).toBe(false)
    expect(parseTaskPatch({ progress: -1 }).ok).toBe(false)
    expect(parseTaskPatch({ progress: 101 }).ok).toBe(false)
    expect(parseTaskPatch({ intervalMinutes: Number.POSITIVE_INFINITY }).ok).toBe(false)
    expect(parseTaskPatch({ agentId: 123 }).ok).toBe(false)
  })
})
