import { describe, expect, it } from 'vitest'
import {
  parseWorkflowRunBody,
  truncateWorkflowNodeInput,
  WORKFLOW_MAX_NODE_INPUT_LENGTH,
} from '@/lib/workflow-run-input'

const baseNode = { id: 'n1', agentId: 'a1', agentName: 'A', agentType: 'chat' }

function body(overrides: Record<string, unknown> = {}) {
  return {
    nodes: [baseNode],
    edges: [],
    input: '开始',
    workflowName: 'w',
    ...overrides,
  }
}

describe('workflow run body parsing', () => {
  it('accepts a minimal valid body', () => {
    const result = parseWorkflowRunBody(body())
    expect(result.ok).toBe(true)
  })

  it('rejects oversized node config fields', () => {
    expect(parseWorkflowRunBody(body({ nodes: [{ ...baseNode, config: { temperature: 5 } }] })).ok).toBe(false)
    expect(parseWorkflowRunBody(body({ nodes: [{ ...baseNode, config: { temperature: 'hot' } }] })).ok).toBe(false)
    expect(parseWorkflowRunBody(body({ nodes: [{ ...baseNode, config: { maxTokens: 0 } }] })).ok).toBe(false)
    expect(parseWorkflowRunBody(body({ nodes: [{ ...baseNode, config: { maxTokens: 8193 } }] })).ok).toBe(false)
    expect(parseWorkflowRunBody(body({ nodes: [{ ...baseNode, config: 123 }] })).ok).toBe(false)
  })

  it('accepts bounded node config', () => {
    const result = parseWorkflowRunBody(body({ nodes: [{ ...baseNode, config: { temperature: 0.4, maxTokens: 2048 } }] }))
    expect(result.ok).toBe(true)
  })

  it.each([
    ['input', body({ input: 'x'.repeat(20_001) })],
    ['workflowName', body({ workflowName: 'x'.repeat(121) })],
    ['nodes', body({ nodes: Array.from({ length: 31 }, (_, i) => ({ ...baseNode, id: `n${i}` })) })],
    ['edges', body({ edges: Array.from({ length: 101 }, (_, i) => ({ from: `f${i}`, to: `t${i}` })) })],
  ])('rejects oversized %s', (_name, value) => {
    expect(parseWorkflowRunBody(value).ok).toBe(false)
  })

  it('caps concatenated node input length', () => {
    expect(truncateWorkflowNodeInput('x'.repeat(100_000)).length).toBe(WORKFLOW_MAX_NODE_INPUT_LENGTH)
    expect(truncateWorkflowNodeInput('abc')).toBe('abc')
  })
})
