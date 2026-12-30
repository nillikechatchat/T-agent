import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  buildContext: vi.fn(),
  buildContextWithEvidence: vi.fn(),
  buildFullContext: vi.fn(),
  buildFullContextWithDetails: vi.fn(),
  loadSkillsContext: vi.fn(),
  buildKnowledgeContext: vi.fn(),
  ensureWorkspace: vi.fn(),
  readFile: vi.fn(),
  initAgentConfigFiles: vi.fn(),
  parseWorkflowMentions: vi.fn(),
  resolveWorkflow: vi.fn(),
  executeWorkflow: vi.fn(),
  formatWorkflowResult: vi.fn(),
  traceRagRetrieve: vi.fn(),
  buildPersonalContext: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: vi.fn() },
    memoryBlock: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'mb1',
          agentId: 'agent-1',
          label: 'persona',
          content: '冷静严谨',
          pinned: true,
          version: 1,
          updatedBy: '',
        },
      ]),
    },
  },
}))
vi.mock('@/lib/local-runtime', () => ({
  localRuntime: {
    memory: {
      buildContext: mocks.buildContext,
      buildContextWithEvidence: mocks.buildContextWithEvidence,
    },
  },
}))
vi.mock('@/lib/agentic-rag', () => ({
  getAgenticRAGEngine: () => ({
    buildFullContext: mocks.buildFullContext,
    buildFullContextWithDetails: mocks.buildFullContextWithDetails,
  }),
}))
vi.mock('@/lib/knowledge', () => ({
  buildKnowledgeContext: mocks.buildKnowledgeContext,
}))
vi.mock('@/lib/agent-config', () => ({
  initAgentConfigFiles: mocks.initAgentConfigFiles,
}))
vi.mock('@/lib/otel-exporter', () => ({
  getTraceManager: () => ({ traceRagRetrieve: mocks.traceRagRetrieve }),
}))
vi.mock('@/lib/workflow-engine', () => ({
  parseWorkflowMentions: mocks.parseWorkflowMentions,
  resolveWorkflow: mocks.resolveWorkflow,
  executeWorkflow: mocks.executeWorkflow,
  formatWorkflowResult: mocks.formatWorkflowResult,
}))
vi.mock('@/lib/skills', () => ({
  loadSkillsContext: mocks.loadSkillsContext,
}))
vi.mock('@/lib/workspace', () => ({
  ensureWorkspace: mocks.ensureWorkspace,
  readFile: mocks.readFile,
}))
vi.mock('@/lib/personal-agent', () => ({
  buildPersonalContext: mocks.buildPersonalContext,
}))

import { compileExecutionContext, loadAgentRuntimeConfig } from '@/lib/execution/context-compiler'

const baseOptions = {
  agentId: 'agent-1',
  conversationId: 'conversation-1',
  userId: 'user-1',
  messages: [{ role: 'user' as const, content: '帮我分析当前架构' }],
  defaultSystemPrompt: '默认系统提示',
}

describe('Context Compiler', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.buildContext.mockResolvedValue('### 记忆\n用户偏好简洁回答')
    mocks.buildContextWithEvidence.mockResolvedValue({
      context: '### 记忆\n用户偏好简洁回答',
      evidence: [{ memoryId: 'direct-memory', weight: 1, source: 'memory_match', rank: 1 }],
    })
    mocks.buildFullContext.mockResolvedValue('### 检索结果\n架构资料')
    mocks.buildFullContextWithDetails.mockResolvedValue({
      context: '### 检索结果\n架构资料',
      memoryEvidence: [{ memoryId: 'rag-memory', weight: 1, source: 'rag', rank: 1 }],
    })
    mocks.loadSkillsContext.mockResolvedValue({ context: '## 技能\n架构分析' })
    mocks.buildKnowledgeContext.mockResolvedValue('知识库内容')
    mocks.ensureWorkspace.mockResolvedValue('C:/workspace/agent-1')
    mocks.readFile.mockImplementation(async (_agentId: string, file: string) =>
      file === 'personality.md' ? '严谨、直接' : '先验证再发布'
    )
    mocks.initAgentConfigFiles.mockResolvedValue(undefined)
    mocks.parseWorkflowMentions.mockReturnValue([])
    mocks.buildPersonalContext.mockResolvedValue('## Personal Agent 当前状态\n- 待办：准备周报')
  })

  it('统一编译所有上下文来源并输出可观测报告', async () => {
    const result = await compileExecutionContext(baseOptions)

    expect(result.systemPrompt).toContain('默认系统提示')
    expect(result.systemPrompt).toContain('架构资料')
    expect(result.systemPrompt).toContain('架构分析')
    expect(result.systemPrompt).toContain('知识库内容')
    expect(result.systemPrompt).toContain('严谨、直接')
    expect(result.systemPrompt).toContain('先验证再发布')
    expect(result.systemPrompt).toContain('常驻核心记忆')
    expect(result.systemPrompt).toContain('冷静严谨')
    expect(result.sources.map((source) => source.name)).toEqual([
      'memory',
      'rag',
      'workflow',
      'skills',
      'knowledge',
      'workspace',
      'rules',
      'memory_blocks',
      'personal',
    ])
    expect(result.sources.every((source) => source.durationMs >= 0)).toBe(true)
    expect(result.totalContextBytes).toBe(result.systemPrompt.length)
    expect(result.stablePrefix).toContain('默认系统提示')
    expect(result.stablePrefix).toContain('先验证再发布')
    // 常驻记忆块注入到稳定前缀，保持 KV-cache 命中
    expect(result.stablePrefix).toContain('常驻核心记忆')
    expect(result.stablePrefix).not.toContain('架构资料')
    expect(result.systemPrompt.indexOf('先验证再发布')).toBeLessThan(
      result.systemPrompt.indexOf('架构资料')
    )
  })

  it('单个上下文来源失败时降级且不阻塞执行', async () => {
    mocks.buildFullContextWithDetails.mockRejectedValue(new Error('RAG unavailable'))
    mocks.buildFullContext.mockRejectedValue(new Error('RAG unavailable'))
    mocks.buildKnowledgeContext.mockRejectedValue(new Error('knowledge unavailable'))

    const result = await compileExecutionContext(baseOptions)

    expect(result.systemPrompt).toContain('默认系统提示')
    expect(result.systemPrompt).toContain('用户偏好简洁回答')
    const rag = result.sources.find((source) => source.name === 'rag')
    expect(rag).toMatchObject({ included: false, error: 'RAG unavailable' })
    expect(result.retrievalEvidence.map((item) => item.memoryId)).toEqual(['direct-memory'])
  })

  it('使用 RAG 时不重复注入记忆上下文', async () => {
    const result = await compileExecutionContext(baseOptions)

    expect(result.systemPrompt).toContain('架构资料')
    expect(result.systemPrompt).not.toContain('用户偏好简洁回答')
    expect(result.retrievalEvidence.map((item) => item.memoryId)).toEqual(['rag-memory'])
  })

  it('无智能体时不读取任何智能体专属上下文', async () => {
    const result = await compileExecutionContext({
      ...baseOptions,
      agentId: undefined,
      conversationId: undefined,
    })

    expect(result.systemPrompt).toBe('默认系统提示')
    expect(result.sources).toEqual([
      expect.objectContaining({ name: 'workflow', included: false }),
    ])
    expect(mocks.buildContext).not.toHaveBeenCalled()
    expect(mocks.ensureWorkspace).not.toHaveBeenCalled()
  })

  it('解析并执行工作流引用', async () => {
    mocks.parseWorkflowMentions.mockReturnValue(['review'])
    mocks.resolveWorkflow.mockResolvedValue({ id: 'workflow-1', name: '架构评审' })
    mocks.executeWorkflow.mockResolvedValue({ steps: [{ agentName: '评审智能体' }] })
    mocks.formatWorkflowResult.mockReturnValue('工作流评审结果')

    const result = await compileExecutionContext({
      ...baseOptions,
      messages: [{ role: 'user', content: '@review 评审当前架构' }],
    })

    expect(result.workflowsExecuted).toHaveLength(1)
    expect(result.systemPrompt).toContain('工作流评审结果')
    expect(mocks.executeWorkflow).toHaveBeenCalledWith('workflow-1', '评审当前架构', 'user-1')
  })

  it('为 personal 智能体注入实时状态，但不影响普通智能体', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.agent.findUnique).mockResolvedValue({
      runtime: 'built-in',
      runtimeConfig: '{}',
      name: 'Nova',
      type: 'personal',
    } as never)

    const personalResult = await compileExecutionContext(baseOptions)

    expect(personalResult.systemPrompt).toContain('Personal Agent 当前状态')
    expect(personalResult.systemPrompt).toContain('准备周报')
    expect(personalResult.stablePrefix).not.toContain('Personal Agent 当前状态')
    expect(mocks.buildPersonalContext).toHaveBeenCalledWith('agent-1')

    vi.mocked(db.agent.findUnique).mockResolvedValue({
      runtime: 'built-in',
      runtimeConfig: '{}',
      name: '普通助手',
      type: 'assistant',
    } as never)
    mocks.buildPersonalContext.mockClear()
    const assistantResult = await compileExecutionContext(baseOptions)

    expect(assistantResult.systemPrompt).not.toContain('Personal Agent 当前状态')
    expect(mocks.buildPersonalContext).not.toHaveBeenCalled()
  })

  it('非法运行时配置回退为空对象', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.agent.findUnique).mockResolvedValue({
      runtime: 'hermes',
      runtimeConfig: '{invalid',
      name: '测试智能体',
      type: 'assistant',
    } as never)

    await expect(loadAgentRuntimeConfig('agent-1')).resolves.toEqual({
      runtimeType: 'hermes',
      runtimeConfig: {},
      agentName: '测试智能体',
      agentType: 'assistant',
    })
  })
})
