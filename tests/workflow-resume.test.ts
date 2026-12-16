import { beforeEach, describe, expect, it, vi } from 'vitest'
import { executeWorkflow, resumeWorkflowRun } from '@/lib/workflow-engine'

const mocks = vi.hoisted(() => ({
  workflowFindUnique: vi.fn(),
  workflowRunFindUnique: vi.fn(),
  workflowRunCreate: vi.fn(),
  workflowRunUpdate: vi.fn(),
  agentFindMany: vi.fn(),
  chatCompletion: vi.fn(),
  planWorkflowLayersWithMoonBit: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    workflow: { findUnique: mocks.workflowFindUnique },
    workflowRun: {
      findUnique: mocks.workflowRunFindUnique,
      create: mocks.workflowRunCreate,
      update: mocks.workflowRunUpdate,
    },
    agent: { findMany: mocks.agentFindMany },
  },
}))

vi.mock('@/lib/llm', () => ({
  chatCompletion: mocks.chatCompletion,
  resolveModel: vi.fn().mockResolvedValue('mock-model'),
}))

vi.mock('@/lib/constraint/moonbit-runtime', () => ({
  planWorkflowLayersWithMoonBit: mocks.planWorkflowLayersWithMoonBit,
}))

vi.mock('@/lib/telemetry-exporter', () => ({
  createProtocolSpan: vi.fn(() => ({ attributes: {} })),
  scheduleTelemetryExport: vi.fn(),
}))

vi.mock('@/lib/trace-context', () => ({
  getTraceContext: vi.fn(() => ({ traceId: 't1', spanId: 's1' })),
  createTraceContext: vi.fn(() => ({ traceId: 't1', spanId: 's1' })),
}))

vi.mock('@/lib/token-optimization', () => ({
  fallbackTokenPolicy: vi.fn((policy) => policy),
  optimizeChatMessages: vi.fn((system: string, messages: unknown[]) => ({
    status: 'ok',
    messages: [{ role: 'system', content: system }, ...messages],
    outputBudget: 1024,
  })),
}))

vi.mock('@/lib/token-optimization-service', () => ({
  resolveTokenOptimizationPolicy: vi.fn().mockResolvedValue({ policy: {} }),
}))

const WORKFLOW = {
  id: 'wf1',
  name: 'demo-flow',
  createdBy: 'user-1',
  nodes: [
    { id: 'n1', agentId: 'a1', agentName: '研究员', agentType: 'general', config: '{}' },
    { id: 'n2', agentId: 'a2', agentName: '写手', agentType: 'general', config: '{}' },
  ],
  edges: [{ id: 'e1', fromNodeId: 'n1', toNodeId: 'n2' }],
}

const AGENTS = [
  { id: 'a1', name: '研究员', systemPrompt: '', model: 'm1', temperature: 0.7 },
  { id: 'a2', name: '写手', systemPrompt: '', model: 'm2', temperature: 0.7 },
]

const PLAN = {
  valid: true,
  layers: [['n1'], ['n2']],
  flatOrder: ['n1', 'n2'],
}

describe('workflow durable checkpoint & resume', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.workflowFindUnique.mockResolvedValue(WORKFLOW)
    mocks.agentFindMany.mockResolvedValue(AGENTS)
    mocks.planWorkflowLayersWithMoonBit.mockReturnValue(PLAN)
    mocks.workflowRunCreate.mockResolvedValue({ id: 'run-1' })
    mocks.workflowRunUpdate.mockResolvedValue({})
    mocks.chatCompletion.mockResolvedValue({ content: '节点输出', totalTokens: 42 })
  })

  it('executes all nodes and persists completion', async () => {
    const result = await executeWorkflow('wf1', '输入', 'user-1')
    expect(result.success).toBe(true)
    expect(result.steps).toHaveLength(2)
    expect(mocks.chatCompletion).toHaveBeenCalledTimes(2)
    const finalUpdate = mocks.workflowRunUpdate.mock.calls.at(-1)
    expect(finalUpdate?.[0].data.status).toBe('completed')
    expect(finalUpdate?.[0].data.resumable).toBe(false)
    expect(finalUpdate?.[0].data.checkpoint).toBe('')
  })

  it('persists per-layer checkpoint while running', async () => {
    await executeWorkflow('wf1', '输入', 'user-1')
    const checkpointUpdates = mocks.workflowRunUpdate.mock.calls
      .map((call) => call[0]?.data)
      .filter((data) => data?.checkpoint && data.status === 'running')
    expect(checkpointUpdates.length).toBeGreaterThanOrEqual(1)
    const checkpoint = JSON.parse(checkpointUpdates[0].checkpoint)
    expect(checkpoint.completedNodeIds).toContain('n1')
    expect(checkpoint.outputs.n1).toBe('节点输出')
    expect(checkpoint.stepByNodeId?.n1?.output).toBe('节点输出')
  })

  it('resumes using stepByNodeId even when completedNodeIds order differs from flatOrder', async () => {
    const checkpoint = {
      completedNodeIds: ['n2', 'n1'],
      outputs: { n1: '研究结论', n2: '最终稿件' },
      steps: [],
      stepByNodeId: {
        n1: { agentName: '研究员', agentType: 'general', output: '研究结论', status: 'success', duration: 8, tokens: 12 },
        n2: { agentName: '写手', agentType: 'general', output: '最终稿件', status: 'success', duration: 9, tokens: 15 },
      },
      totalTokens: 27,
    }
    mocks.workflowRunFindUnique.mockResolvedValue({
      id: 'run-12',
      workflowId: 'wf1',
      createdBy: 'user-1',
      input: '输入',
      status: 'running',
      checkpoint: JSON.stringify(checkpoint),
    })

    const result = await executeWorkflow('wf1', '输入', 'user-1', { runId: 'run-12' })
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
    expect(result.steps[0].output).toBe('研究结论')
    expect(result.steps[1].output).toBe('最终稿件')
  })

  it('resumes from checkpoint skipping completed nodes', async () => {
    const checkpoint = {
      completedNodeIds: ['n1'],
      outputs: { n1: '已完成的研究' },
      steps: [
        { agentName: '研究员', agentType: 'general', output: '已完成的研究', status: 'success', duration: 10, tokens: 20 },
      ],
      totalTokens: 20,
    }
    mocks.workflowRunFindUnique.mockResolvedValue({
      id: 'run-9',
      workflowId: 'wf1',
      createdBy: 'user-1',
      input: '原始输入',
      status: 'running',
      checkpoint: JSON.stringify(checkpoint),
    })

    const result = await executeWorkflow('wf1', '原始输入', 'user-1', { runId: 'run-9' })
    // n1 已恢复，仅执行 n2
    expect(mocks.chatCompletion).toHaveBeenCalledTimes(1)
    expect(result.success).toBe(true)
    expect(result.steps).toHaveLength(2)
    expect(result.steps[0].output).toBe('已完成的研究')
    expect(result.totalTokens).toBe(20 + 42)
  })

  it('skips all LLM calls when checkpoint covers every node', async () => {
    const checkpoint = {
      completedNodeIds: ['n1', 'n2'],
      outputs: { n1: '研究', n2: '成稿' },
      steps: [
        { agentName: '研究员', agentType: 'general', output: '研究', status: 'success', duration: 10, tokens: 10 },
        { agentName: '写手', agentType: 'general', output: '成稿', status: 'success', duration: 10, tokens: 10 },
      ],
      totalTokens: 20,
    }
    mocks.workflowRunFindUnique.mockResolvedValue({
      id: 'run-10',
      workflowId: 'wf1',
      createdBy: 'user-1',
      input: '原始输入',
      status: 'suspended',
      checkpoint: JSON.stringify(checkpoint),
    })

    const result = await executeWorkflow('wf1', '原始输入', 'user-1', { runId: 'run-10' })
    expect(mocks.chatCompletion).not.toHaveBeenCalled()
    expect(result.success).toBe(true)
    expect(result.finalOutput).toBe('成稿')
  })

  it('resumeWorkflowRun loads run and resumes via workflowId', async () => {
    const checkpoint = {
      completedNodeIds: ['n1'],
      outputs: { n1: '研究' },
      steps: [
        { agentName: '研究员', agentType: 'general', output: '研究', status: 'success', duration: 5, tokens: 5 },
      ],
      totalTokens: 5,
    }
    mocks.workflowRunFindUnique.mockResolvedValue({
      id: 'run-11',
      workflowId: 'wf1',
      createdBy: 'user-1',
      input: '恢复输入',
      status: 'running',
      checkpoint: JSON.stringify(checkpoint),
    })

    const result = await resumeWorkflowRun('run-11')
    expect(result.runId).toBe('run-11')
    expect(mocks.chatCompletion).toHaveBeenCalledTimes(1)
  })

  it('returns failure when run record missing', async () => {
    mocks.workflowRunFindUnique.mockResolvedValue(null)
    const result = await resumeWorkflowRun('missing-run')
    expect(result.success).toBe(false)
    expect(result.finalOutput).toContain('不存在')
  })
})
