import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  conversationFindFirst: vi.fn(),
  resolveTokenOptimizationPolicy: vi.fn(),
  getToolsForAgent: vi.fn(),
  executeTool: vi.fn(),
  shouldPause: vi.fn(),
  createSnapshot: vi.fn(),
  markSessionApproved: vi.fn(),
  isAllowAllForSession: vi.fn(),
  traceToolCall: vi.fn(),
  scheduleMemoryExtraction: vi.fn(),
  extractTasksFromReply: vi.fn(),
  adaptMemoryCapacity: vi.fn(),
  createExecutionTrace: vi.fn(),
  isPiAgent: vi.fn(),
  shouldConfirm: vi.fn(),
  getCollabMode: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findFirst: mocks.conversationFindFirst },
  },
}))
vi.mock('@/lib/token-optimization-service', () => ({
  resolveTokenOptimizationPolicy: mocks.resolveTokenOptimizationPolicy,
}))
vi.mock('@/lib/tools', () => ({
  getToolsForAgent: mocks.getToolsForAgent,
  executeTool: mocks.executeTool,
}))
vi.mock('@/lib/hitl-manager', () => ({
  ApprovalLevel: {
    LOW: 'LOW',
    MEDIUM: 'MEDIUM',
    HIGH: 'HIGH',
    CRITICAL: 'CRITICAL',
  },
  getHITLManager: () => ({
    shouldPause: mocks.shouldPause,
    createSnapshot: mocks.createSnapshot,
    markSessionApproved: mocks.markSessionApproved,
    isAllowAllForSession: mocks.isAllowAllForSession,
  }),
}))
vi.mock('@/lib/otel-exporter', () => ({
  getTraceManager: () => ({
    traceToolCall: mocks.traceToolCall,
  }),
}))
vi.mock('@/lib/memory-context', () => ({
  scheduleMemoryExtraction: mocks.scheduleMemoryExtraction,
  extractTasksFromReply: mocks.extractTasksFromReply,
}))
vi.mock('@/lib/memory-growth', async () => {
  const actual = await vi.importActual<typeof import('@/lib/memory-growth')>(
    '@/lib/memory-growth'
  )
  return {
    ...actual,
    adaptMemoryCapacity: mocks.adaptMemoryCapacity,
  }
})
vi.mock('@/lib/harness-evolution/trace-service', () => ({
  createExecutionTrace: mocks.createExecutionTrace,
}))
vi.mock('@/lib/pi-evolution', () => ({
  isPiAgent: mocks.isPiAgent,
  piEvolve: vi.fn(),
}))
vi.mock('@/lib/collab-mode', () => ({
  shouldConfirm: mocks.shouldConfirm,
  getCollabMode: mocks.getCollabMode,
}))

import type { StreamChunk } from '@/lib/llm'
import { DEFAULT_TOKEN_POLICY } from '@/lib/token-optimization'
import { createConstraintEngine } from '@/lib/constraint'
import {
  checkToolCallConstraint,
  executeGovernedToolBatch,
  planExecutionBudget,
  schedulePostTurnLifecycle,
  verifyReplyQuality,
} from '@/lib/execution'

describe('Execution Pipeline Architecture', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.resolveTokenOptimizationPolicy.mockResolvedValue({
      id: 'policy-1',
      policy: { ...DEFAULT_TOKEN_POLICY, scope: 'chat' },
    })
    mocks.conversationFindFirst.mockResolvedValue({ complexityTier: 'complex' })
    mocks.getToolsForAgent.mockResolvedValue([
      {
        definition: { name: 'read_file', description: 'read', parameters: [] },
      },
    ])
    mocks.executeTool.mockResolvedValue({ success: true, output: 'file content' })
    mocks.shouldPause.mockResolvedValue(null)
    mocks.shouldConfirm.mockResolvedValue(false)
    mocks.getCollabMode.mockResolvedValue('on_exception')
    mocks.isAllowAllForSession.mockReturnValue(false)
    mocks.traceToolCall.mockResolvedValue(undefined)
    mocks.extractTasksFromReply.mockResolvedValue(undefined)
    mocks.createExecutionTrace.mockResolvedValue(undefined)
    mocks.isPiAgent.mockResolvedValue(false)
  })

  it('planExecutionBudget 按 agentId 隔离查询会话复杂度并计算轮次上限', async () => {
    const plan = await planExecutionBudget({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      systemPrompt: '系统提示',
      messages: [{ role: 'user', content: '请重构整个执行内核架构' }],
    })

    expect(mocks.conversationFindFirst).toHaveBeenCalledWith({
      where: { id: 'conv-1', agentId: 'agent-1' },
      select: { complexityTier: true },
    })
    expect(plan.conversationComplexityTier).toBe('complex')
    expect(plan.maxToolRounds).toBe(25)
    expect(plan.tokenPlan.status).toBe('ready')
    expect(plan.promptCacheKey).toBeTruthy()
  })

  it('planExecutionBudget 支持请求级指定轮次与不限轮次', async () => {
    const limited = await planExecutionBudget({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      systemPrompt: '系统提示',
      messages: [{ role: 'user', content: '请快速查询' }],
      toolRounds: { mode: 'limited', maxRounds: 7 },
    })
    expect(limited.maxToolRounds).toBe(7)

    const unlimited = await planExecutionBudget({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      systemPrompt: '系统提示',
      messages: [{ role: 'user', content: '请持续执行' }],
      toolRounds: { mode: 'unlimited' },
    })
    expect(unlimited.maxToolRounds).toBe(2_147_483_647)
  })

  it('verifyReplyQuality 使用 MoonBit 确定性验证器输出质量评分与问题列表', () => {
    const good = verifyReplyQuality(
      '我已经完成了四阶段执行内核的完整架构重构，涵盖多源上下文编译器、自适应复杂度与预算规划器、治理型工具执行网关以及回合后置生命周期管道，并且已经通过了全部自动化单元测试、TypeScript 类型检查与静态代码分析验证，所有核心模块与接口状态均稳定正常。',
      '请帮我重构架构',
      [{ name: 'shell', success: true, output: 'tests passed' }]
    )
    expect(good.valid).toBe(true)
    expect(good.severity).toBe('ok')
    expect(good.score).toBe(1)

    const badError = verifyReplyQuality(
      '抱歉，请求失败：invalid api key',
      '请帮我分析日志'
    )
    expect(badError.valid).toBe(false)
    expect(badError.severity).toBe('error')
    expect(badError.score).toBeLessThan(0.5)

    const fakeComplete = verifyReplyQuality(
      '任务已完成，请查收刚才的构建结果与部署产物，所有步骤均已执行完毕，构建输出日志见上方详情说明。',
      '请帮我运行构建',
      [{ name: 'shell', success: false, output: '' }]
    )
    expect(fakeComplete.severity).toBe('warn')
    expect(fakeComplete.issues.some((i) => i.includes('执行失败但回复声称完成'))).toBe(true)
  })

  it('checkToolCallConstraint 拦截高危越权命令并放行正常调用', async () => {
    const engine = createConstraintEngine({ agentId: 'agent-1' })

    const safeOutcome = await checkToolCallConstraint(
      engine,
      'agent-1',
      'read_file',
      { path: 'README.md' }
    )
    expect(safeOutcome.blocked).toBe(false)

    const dangerousOutcome = await checkToolCallConstraint(
      engine,
      'agent-1',
      'shell',
      { command: 'sudo rm -rf /' }
    )
    expect(dangerousOutcome.blocked).toBe(true)
    expect(dangerousOutcome.reason).toContain('危险操作')
  })

  it('executeGovernedToolBatch 支持 HITL 风险暂停快照与正常工具执行', async () => {
    mocks.shouldPause
      .mockResolvedValueOnce('HIGH')
      .mockResolvedValueOnce(null)
    mocks.createSnapshot.mockResolvedValue({ id: 'snap-1' })

    const generator = executeGovernedToolBatch({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      toolTurn: 1,
      pendingToolCalls: [
        { id: 'call-1', name: 'shell', args: { command: 'rm a.txt' } },
        { id: 'call-2', name: 'read_file', args: { path: 'a.txt' } },
      ],
      chatMessages: [],
      fullReply: '',
      fullThinking: '',
    })

    const chunks: StreamChunk[] = []
    let step = await generator.next()
    while (!step.done) {
      chunks.push(step.value)
      step = await generator.next()
    }

    expect(chunks).toHaveLength(1)
    expect(chunks[0]).toMatchObject({
      type: 'hitl_approval_required',
      tool: 'shell',
      callId: 'call-1',
    })
    expect(step.value.blockedCallIds.has('call-1')).toBe(true)
    expect(step.value.toolResults).toHaveLength(1)
    expect(step.value.toolResults[0].callId).toBe('call-2')
  })

  it('executeGovernedToolBatch 对连续只读工具并行执行并保留输出顺序', async () => {
    let activeCalls = 0
    let maxConcurrent = 0
    mocks.executeTool.mockImplementation(async (_agentId: string, name: string, args: Record<string, unknown>) => {
      activeCalls++
      maxConcurrent = Math.max(maxConcurrent, activeCalls)
      await new Promise((resolve) => setTimeout(resolve, 20))
      activeCalls--
      return { success: true, output: `${name}:${String(args.path ?? '')}` }
    })

    const generator = executeGovernedToolBatch({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      toolTurn: 1,
      pendingToolCalls: [
        { id: 'call-1', name: 'read_file', args: { path: 'a.ts' } },
        { id: 'call-2', name: 'read_file', args: { path: 'b.ts' } },
        { id: 'call-3', name: 'list_files', args: {} },
      ],
      chatMessages: [],
      fullReply: '',
      fullThinking: '',
    })

    let step = await generator.next()
    while (!step.done) {
      step = await generator.next()
    }

    expect(maxConcurrent).toBeGreaterThan(1)
    expect(step.value.toolResults.map((r) => r.callId)).toEqual(['call-1', 'call-2', 'call-3'])
  })

  it('schedulePostTurnLifecycle 异步触发记忆提取、任务提取与复杂度自适应', () => {
    schedulePostTurnLifecycle({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      userMessage: '帮我规划架构',
      reply: '这是完整的架构改造方案说明，包含分层设计与验证策略。',
      messages: [{ role: 'user', content: '帮我规划架构' }],
      contextSources: [{ name: 'rag', included: true, bytes: 120, durationMs: 5 }],
    })

    expect(mocks.scheduleMemoryExtraction).toHaveBeenCalledWith(
      'agent-1',
      'conv-1',
      '帮我规划架构',
      expect.any(String)
    )
    expect(mocks.adaptMemoryCapacity).toHaveBeenCalled()
    expect(mocks.extractTasksFromReply).toHaveBeenCalled()
    expect(mocks.createExecutionTrace).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: 'agent-1',
        conversationId: 'conv-1',
        category: 'api_design',
        feedback: 'positive',
      })
    )
  })

  it('confirm_each 命中的普通工具进入持久化 HITL 审批而不是只记录日志', async () => {
    mocks.shouldConfirm.mockResolvedValueOnce(true)
    mocks.createSnapshot.mockResolvedValue({ id: 'snap-collab-1' })

    const generator = executeGovernedToolBatch({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      toolTurn: 1,
      pendingToolCalls: [
        { id: 'call-1', name: 'memory_save', args: { content: 'remember this' } },
      ],
      chatMessages: [],
      fullReply: '',
      fullThinking: '',
    })

    const chunks: StreamChunk[] = []
    let step = await generator.next()
    while (!step.done) {
      chunks.push(step.value)
      step = await generator.next()
    }

    expect(chunks[0]).toMatchObject({
      type: 'hitl_approval_required',
      callId: 'call-1',
      result: { hitlSnapshotId: 'snap-collab-1' },
    })
    expect(mocks.createSnapshot).toHaveBeenCalledWith(expect.objectContaining({
      approvalLevel: 'HIGH',
      pendingToolCall: expect.objectContaining({ callId: 'call-1' }),
    }))
    expect(mocks.executeTool).not.toHaveBeenCalled()
    expect(step.value.blockedCallIds.has('call-1')).toBe(true)
  })

  it('full_access 跳过交互式审批但保持工具执行与审计链路', async () => {
    mocks.shouldPause.mockResolvedValue('CRITICAL')
    mocks.shouldConfirm.mockResolvedValue(true)

    const generator = executeGovernedToolBatch({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      toolTurn: 1,
      pendingToolCalls: [
        { id: 'call-1', name: 'shell', args: { command: 'echo ok' } },
      ],
      chatMessages: [],
      fullReply: '',
      fullThinking: '',
      authorizationMode: 'full_access',
    })

    const chunks: StreamChunk[] = []
    let step = await generator.next()
    while (!step.done) {
      chunks.push(step.value)
      step = await generator.next()
    }

    expect(chunks).toHaveLength(0)
    expect(mocks.shouldPause).not.toHaveBeenCalled()
    expect(mocks.shouldConfirm).not.toHaveBeenCalled()
    expect(mocks.executeTool).toHaveBeenCalledWith('agent-1', 'shell', { command: 'echo ok' })
    expect(step.value.blockedCallIds.size).toBe(0)
    expect(step.value.toolResults).toHaveLength(1)
  })

  it('当前会话全部允许后同时跳过 HITL 与协作确认', async () => {
    mocks.isAllowAllForSession.mockReturnValue(true)
    mocks.shouldPause.mockResolvedValue('CRITICAL')
    mocks.shouldConfirm.mockResolvedValue(true)

    const generator = executeGovernedToolBatch({
      agentId: 'agent-1',
      conversationId: 'conv-1',
      toolTurn: 1,
      pendingToolCalls: [
        { id: 'call-1', name: 'shell', args: { command: 'echo ok' } },
      ],
      chatMessages: [],
      fullReply: '',
      fullThinking: '',
      authorizationMode: 'confirm_each',
    })

    let step = await generator.next()
    while (!step.done) {
      step = await generator.next()
    }

    expect(mocks.shouldPause).not.toHaveBeenCalled()
    expect(mocks.shouldConfirm).not.toHaveBeenCalled()
    expect(mocks.executeTool).toHaveBeenCalledTimes(1)
    expect(step.value.blockedCallIds.size).toBe(0)
  })
})
