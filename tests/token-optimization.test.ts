import { describe, expect, it, vi } from 'vitest'
import {
  adaptiveTokenSettings,
  classifyTokenTask,
  createContextFragment,
  DEFAULT_TOKEN_POLICY,
  estimateTokens,
  fallbackTokenPolicy,
  optimizeChatMessages,
  planTokenBudget,
  stablePromptCacheKey,
  validateTokenPolicy,
} from '@/lib/token-optimization'
import { recordTokenOptimizationRun, resolveTokenOptimizationPolicy } from '@/lib/token-optimization-service'
import { db } from '@/lib/db'

describe('Token budget planner', () => {
  it('should use conservative budgets for high-stakes prompts', () => {
    const settings = adaptiveTokenSettings(DEFAULT_TOKEN_POLICY, '请解释医疗诊断的风险')

    expect(settings).toMatchObject({ taskTier: 'high_stakes', compressionProfile: 'conservative' })
    expect(settings.policy.inputBudget).toBe(9_600)
  })

  it('should use aggressive compression for deterministic implementation tasks', () => {
    const settings = adaptiveTokenSettings(DEFAULT_TOKEN_POLICY, '实现 API 并补充测试')

    expect(settings).toMatchObject({ taskTier: 'deterministic', compressionProfile: 'aggressive' })
    expect(settings.policy.inputBudget).toBe(6_000)
  })

  it('should classify creative requests before generic routine requests', () => {
    expect(classifyTokenTask('为产品写一个创意故事')).toBe('creative')
  })

  it('should derive a stable cache key without user message content', () => {
    const first = stablePromptCacheKey('agent-1', 2, 'stable system instructions')
    const second = stablePromptCacheKey('agent-1', 2, 'stable system instructions')
    const changed = stablePromptCacheKey('agent-1', 2, 'changed instructions')

    expect(first).toBe(second)
    expect(first).not.toBe(changed)
    expect(first).toHaveLength(64)
  })

  it('should estimate Chinese characters conservatively', () => {
    expect(estimateTokens('你好世界')).toBe(4)
    expect(estimateTokens('eight')).toBe(2)
  })

  it('should keep required fragments and select relevant context within budgets', () => {
    const plan = planTokenBudget({
      ...DEFAULT_TOKEN_POLICY,
      inputBudget: 20,
      retrievalBudget: 4,
      historyBudget: 3,
    }, [
      createContextFragment({ id: 'system', source: 'system', content: '安全规则', relevance: 1, priority: 100, freshness: 1, required: true }),
      createContextFragment({ id: 'user', source: 'user', content: '当前问题', relevance: 1, priority: 100, freshness: 1, required: true }),
      createContextFragment({ id: 'rag-high', source: 'rag', content: '证据', tokenEstimate: 2, relevance: 0.9, priority: 10, freshness: 5, required: false }),
      createContextFragment({ id: 'rag-low', source: 'rag', content: '较低相关内容', tokenEstimate: 3, relevance: 0.3, priority: 10, freshness: 4, required: false }),
      createContextFragment({ id: 'history', source: 'history', content: '历史', tokenEstimate: 2, relevance: 0.8, priority: 8, freshness: 3, required: false }),
    ])

    expect(plan.status).toBe('ready')
    expect(plan.selected.map((fragment) => fragment.id)).toEqual(['system', 'user', 'rag-high', 'history'])
    expect(plan.excluded).toEqual([expect.objectContaining({ id: 'rag-low', selectionReason: 'source_budget_exceeded' })])
    expect(plan.inputTokensEstimated).toBeLessThanOrEqual(20)
    expect(plan.baselineInputTokensEstimated).toBeGreaterThan(plan.inputTokensEstimated)
  })

  it('should report an actionable result when required context exceeds the budget', () => {
    const plan = planTokenBudget({ ...DEFAULT_TOKEN_POLICY, inputBudget: 2 }, [
      createContextFragment({ id: 'system', source: 'system', content: '安全约束', relevance: 1, priority: 100, freshness: 1, required: true }),
    ])

    expect(plan).toMatchObject({ status: 'budget_exceeded', reason: 'Required context exceeds the input budget' })
  })

  it('should reject policies with invalid fallback budgets', () => {
    expect(validateTokenPolicy({
      ...DEFAULT_TOKEN_POLICY,
      inputBudget: 100,
      fallbackInputBudget: 99,
    })).toContain('fallbackInputBudget must cover inputBudget')
  })

  it('should expand the budget only when the primary plan cannot fit required context', () => {
    const policy = { ...DEFAULT_TOKEN_POLICY, inputBudget: 2, fallbackInputBudget: 20, outputBudget: 3, fallbackOutputBudget: 8 }
    const fragments = [createContextFragment({ id: 'system', source: 'system', content: '安全约束', relevance: 1, priority: 1, freshness: 1, required: true })]

    expect(planTokenBudget(policy, fragments).status).toBe('budget_exceeded')
    expect(planTokenBudget(fallbackTokenPolicy(policy), fragments)).toMatchObject({ status: 'ready', outputBudget: 8 })
  })

  it('should retain the current user message and compact older history', () => {
    const optimized = optimizeChatMessages('规则', [
      { role: 'user', content: '旧问题' },
      { role: 'assistant', content: '旧回复内容' },
      { role: 'user', content: '当前问题' },
    ], { ...DEFAULT_TOKEN_POLICY, inputBudget: 10, historyBudget: 1 })

    expect(optimized.status).toBe('ready')
    expect(optimized.messages).toEqual([
      { role: 'system', content: '规则' },
      { role: 'user', content: '当前问题' },
    ])
  })
})

describe('Token policy resolution', () => {
  it('should prefer the agent policy over the global policy', async () => {
    vi.mocked(db.tokenOptimizationPolicy.findFirst)
      .mockResolvedValueOnce({ id: 'agent-policy', ...DEFAULT_TOKEN_POLICY, scope: 'chat' } as never)

    await expect(resolveTokenOptimizationPolicy('agent-1', 'chat')).resolves.toMatchObject({ id: 'agent-policy', policy: { scope: 'chat' } })
    expect(db.tokenOptimizationPolicy.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { agentId: 'agent-1', scope: 'chat', enabled: true } }))
  })

  it('should persist estimated savings, fallback usage, and quality status', async () => {
    const plan = planTokenBudget({ ...DEFAULT_TOKEN_POLICY, inputBudget: 5 }, [
      createContextFragment({ id: 'system', source: 'system', content: '规则', tokenEstimate: 2, relevance: 1, priority: 2, freshness: 1, required: true }),
      createContextFragment({ id: 'history', source: 'history', content: '旧上下文', tokenEstimate: 10, relevance: 0, priority: 0, freshness: 0, required: false }),
    ])
    vi.mocked(db.tokenOptimizationRun.create).mockResolvedValue({ id: 'run-1' } as never)
    vi.mocked(db.tokenOptimizationFragment.createMany).mockResolvedValue({ count: 0 } as never)

    await recordTokenOptimizationRun({ policyId: 'policy-1', policy: DEFAULT_TOKEN_POLICY, plan, fallbackUsed: true, qualityStatus: 'PASS' })

    expect(db.tokenOptimizationRun.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ savedTokens: 10, fallbackUsed: true, qualityStatus: 'PASS' }) }))
  })
})
