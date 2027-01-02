import { describe, expect, it } from 'vitest'
import { isSafeA2ATaskId, normalizeA2AAgentId } from '@/lib/a2a-request-input'

describe('normalizeA2AAgentId', () => {
  it('falls back to default for missing, blank, or oversized ids', () => {
    expect(normalizeA2AAgentId(null)).toBe('default')
    expect(normalizeA2AAgentId('')).toBe('default')
    expect(normalizeA2AAgentId('   ')).toBe('default')
    expect(normalizeA2AAgentId('a'.repeat(129))).toBe('default')
  })

  it('trims and keeps valid agent ids', () => {
    expect(normalizeA2AAgentId(' agent-1 ')).toBe('agent-1')
    expect(normalizeA2AAgentId('a'.repeat(128))).toHaveLength(128)
  })
})

describe('isSafeA2ATaskId', () => {
  it.each([
    'task_123',
    'task.1',
    'task:child',
    'a-1_b.2:c',
  ])('accepts %s', (id) => {
    expect(isSafeA2ATaskId(id)).toBe(true)
  })

  it.each([
    '',
    'task id',
    'task/id',
    'task\\id',
    '../etc/passwd',
    'task?query=1',
    'task#frag',
    '任务',
    'task'.repeat(33),
  ])('rejects %s', (id) => {
    expect(isSafeA2ATaskId(id)).toBe(false)
  })
})
