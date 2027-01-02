import { createHash } from 'crypto'
import { estimateTokensWithMoonBit } from '@/lib/constraint/moonbit-runtime'

export type TokenOptimizationScope = 'chat' | 'group-chat' | 'workflow' | 'subagent' | 'default'

export type TokenTaskTier = 'routine' | 'high_stakes' | 'creative' | 'deterministic'

export type TokenCompressionProfile = 'conservative' | 'balanced' | 'aggressive'

// 模型 API 定价（美元/百万 token），用于成本追踪
// 参考各模型官方定价，优先匹配最新版本
const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  'deepseek-chat': { input: 0.27, output: 1.10 },
  'deepseek-reasoner': { input: 0.55, output: 2.19 },
  'gpt-5.1': { input: 1.50, output: 8.00 },
  'gpt-5': { input: 2.50, output: 10.00 },
  'claude-opus-4-5': { input: 15.00, output: 75.00 },
  'claude-sonnet-4-5': { input: 3.00, output: 15.00 },
  'gemini-2.5-pro': { input: 1.25, output: 10.00 },
  'gemini-2.5-flash': { input: 0.15, output: 0.60 },
}

export function estimateApiCost(model: string | undefined, inputTokens: number, outputTokens: number): number {
  if (!model || inputTokens < 0 || outputTokens < 0) return 0
  const pricing = MODEL_PRICING[model]
  if (!pricing) {
    // 对未知模型使用中等区间（$1/$4 per MTok）
    return (inputTokens / 1_000_000) * 1.0 + (outputTokens / 1_000_000) * 4.0
  }
  return (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output
}

export type ContextSource =
  | 'system'
  | 'user'
  | 'history'
  | 'memory'
  | 'rag'
  | 'knowledge'
  | 'skill'
  | 'tool'
  | 'workflow'

export interface TokenPolicy {
  version: number
  scope: TokenOptimizationScope
  inputBudget: number
  outputBudget: number
  historyBudget: number
  retrievalBudget: number
  skillBudget: number
  toolBudget: number
  fallbackInputBudget: number
  fallbackOutputBudget: number
}

export interface ContextFragment {
  id: string
  source: ContextSource
  content: string
  tokenEstimate: number
  relevance: number
  priority: number
  freshness: number
  required: boolean
  selectionReason?: string
}

export interface TokenPlan {
  status: 'ready' | 'budget_exceeded'
  selected: ContextFragment[]
  excluded: ContextFragment[]
  inputTokensEstimated: number
  baselineInputTokensEstimated: number
  outputBudget: number
  strategyVersion: number
  reason?: string
}

export interface TokenOptimizedMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface AdaptiveTokenSettings {
  taskTier: TokenTaskTier
  compressionProfile: TokenCompressionProfile
  policy: TokenPolicy
}

export const DEFAULT_TOKEN_POLICY: TokenPolicy = {
  version: 1,
  scope: 'default',
  inputBudget: 8_000,
  outputBudget: 8_192,
  historyBudget: 2_000,
  retrievalBudget: 2_400,
  skillBudget: 1_200,
  toolBudget: 1_200,
  fallbackInputBudget: 12_000,
  fallbackOutputBudget: 16_384,
}

const HIGH_STAKES_PATTERN = /legal|law|contract|medical|health|diagnos|financial|tax|compliance|security|安全|法律|合同|医疗|诊断|财务|税务|合规/i
const CREATIVE_PATTERN = /creative|brainstorm|story|poem|copywriting|design concept|创意|头脑风暴|故事|诗歌|文案|设计灵感/i
const DETERMINISTIC_PATTERN = /code|implement|debug|test|sql|json|api|migration|编程|实现|调试|测试|接口|迁移/i

const CJK_CHARACTER = /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af]/

function isOptionalBudgetSource(source: ContextSource): boolean {
  return source === 'history' || source === 'memory' || source === 'rag' || source === 'knowledge' || source === 'skill' || source === 'tool'
}

function budgetForSource(policy: TokenPolicy, source: ContextSource): number {
  if (source === 'history') return policy.historyBudget
  if (source === 'memory' || source === 'rag' || source === 'knowledge') return policy.retrievalBudget
  if (source === 'skill') return policy.skillBudget
  if (source === 'tool') return policy.toolBudget
  return policy.inputBudget
}

function sortFragments(fragments: ContextFragment[]): ContextFragment[] {
  return [...fragments].sort((left, right) =>
    right.priority - left.priority ||
    right.relevance - left.relevance ||
    right.freshness - left.freshness ||
    left.tokenEstimate - right.tokenEstimate ||
    left.id.localeCompare(right.id)
  )
}

export function estimateTokens(content: string): number {
  if (!content) return 0

  // 优先使用 MoonBit 确定性内核，保证跨语言同一口径
  const moonBitEstimate = estimateTokensWithMoonBit(content)
  if (moonBitEstimate !== null) return moonBitEstimate

  let estimated = 0
  let latinCharacters = 0
  for (const character of content) {
    if (CJK_CHARACTER.test(character)) {
      estimated += 1
    } else {
      latinCharacters++
    }
  }
  return estimated + Math.ceil(latinCharacters / 4)
}

export function createContextFragment(
  fragment: Omit<ContextFragment, 'tokenEstimate'> & { tokenEstimate?: number }
): ContextFragment {
  return {
    ...fragment,
    tokenEstimate: fragment.tokenEstimate ?? estimateTokens(fragment.content),
  }
}

export function validateTokenPolicy(policy: TokenPolicy): string[] {
  const errors: string[] = []
  const budgets: Array<[string, number]> = [
    ['inputBudget', policy.inputBudget],
    ['outputBudget', policy.outputBudget],
    ['historyBudget', policy.historyBudget],
    ['retrievalBudget', policy.retrievalBudget],
    ['skillBudget', policy.skillBudget],
    ['toolBudget', policy.toolBudget],
    ['fallbackInputBudget', policy.fallbackInputBudget],
    ['fallbackOutputBudget', policy.fallbackOutputBudget],
  ]
  for (const [name, value] of budgets) {
    if (!Number.isInteger(value) || value < 1) errors.push(`${name} must be a positive integer`)
  }
  if (policy.fallbackInputBudget < policy.inputBudget) errors.push('fallbackInputBudget must cover inputBudget')
  if (policy.fallbackOutputBudget < policy.outputBudget) errors.push('fallbackOutputBudget must cover outputBudget')
  return errors
}

export function fallbackTokenPolicy(policy: TokenPolicy): TokenPolicy {
  return {
    ...policy,
    inputBudget: policy.fallbackInputBudget,
    outputBudget: policy.fallbackOutputBudget,
  }
}

export function classifyTokenTask(content: string): TokenTaskTier {
  if (HIGH_STAKES_PATTERN.test(content)) return 'high_stakes'
  if (CREATIVE_PATTERN.test(content)) return 'creative'
  if (DETERMINISTIC_PATTERN.test(content)) return 'deterministic'
  return 'routine'
}

export function compressionProfileForTask(taskTier: TokenTaskTier): TokenCompressionProfile {
  if (taskTier === 'high_stakes') return 'conservative'
  if (taskTier === 'creative') return 'balanced'
  if (taskTier === 'deterministic') return 'aggressive'
  return 'balanced'
}

export function adaptiveTokenSettings(policy: TokenPolicy, content: string): AdaptiveTokenSettings {
  const taskTier = classifyTokenTask(content)
  const compressionProfile = compressionProfileForTask(taskTier)
  const multiplier = compressionProfile === 'conservative' ? 1.2 : compressionProfile === 'aggressive' ? 0.75 : 1
  const scale = (budget: number) => Math.max(1, Math.round(budget * multiplier))

  return {
    taskTier,
    compressionProfile,
    policy: {
      ...policy,
      inputBudget: scale(policy.inputBudget),
      outputBudget: scale(policy.outputBudget),
      historyBudget: scale(policy.historyBudget),
      retrievalBudget: scale(policy.retrievalBudget),
      skillBudget: scale(policy.skillBudget),
      toolBudget: scale(policy.toolBudget),
    },
  }
}

// 基于复杂度的自适应预算缩放（MC 论文核心：容量随复杂度增长）
export type ComplexityTier = 'simple' | 'moderate' | 'complex' | 'very_complex'

const COMPLEXITY_MULTIPLIERS: Record<ComplexityTier, number> = {
  simple: 0.8,
  moderate: 1.0,
  complex: 1.4,
  very_complex: 2.0,
}

export function scaleTokenBudgetByComplexity(
  policy: TokenPolicy,
  complexityTier: ComplexityTier,
  toolDepth: number
): TokenPolicy {
  const baseMultiplier = COMPLEXITY_MULTIPLIERS[complexityTier]
  const depthBonus = Math.min(toolDepth * 0.05, 0.3)
  const finalMultiplier = baseMultiplier + depthBonus

  const scale = (budget: number) => Math.max(1, Math.round(budget * finalMultiplier))

  return {
    ...policy,
    inputBudget: scale(policy.inputBudget),
    outputBudget: scale(policy.outputBudget),
    historyBudget: scale(policy.historyBudget),
    retrievalBudget: scale(policy.retrievalBudget),
    skillBudget: scale(policy.skillBudget),
    toolBudget: scale(policy.toolBudget),
    fallbackInputBudget: scale(policy.fallbackInputBudget),
    fallbackOutputBudget: scale(policy.fallbackOutputBudget),
  }
}

export function stablePromptCacheKey(agentId: string | undefined, policyVersion: number, stablePrefix: string): string {
  const scope = agentId || 'global'
  const prefixDigest = createHash('sha256').update(stablePrefix).digest('hex')
  return createHash('sha256').update(`${scope}:${policyVersion}:${prefixDigest}`).digest('hex')
}

export function planTokenBudget(policy: TokenPolicy, fragments: ContextFragment[]): TokenPlan {
  const baselineInputTokensEstimated = fragments.reduce((total, fragment) => total + fragment.tokenEstimate, 0)
  const required = sortFragments(fragments.filter((fragment) => fragment.required))
  const requiredTokens = required.reduce((total, fragment) => total + fragment.tokenEstimate, 0)
  if (requiredTokens > policy.inputBudget) {
    return {
      status: 'budget_exceeded',
      selected: required,
      excluded: sortFragments(fragments.filter((fragment) => !fragment.required)),
      inputTokensEstimated: requiredTokens,
      baselineInputTokensEstimated,
      outputBudget: policy.outputBudget,
      strategyVersion: policy.version,
      reason: 'Required context exceeds the input budget',
    }
  }

  const selected = required.map((fragment) => ({ ...fragment, selectionReason: 'required' }))
  const excluded: ContextFragment[] = []
  const sourceUsage = new Map<ContextSource, number>()
  let totalTokens = requiredTokens

  for (const fragment of sortFragments(fragments.filter((item) => !item.required))) {
    const sourceBudget = budgetForSource(policy, fragment.source)
    const usedBySource = sourceUsage.get(fragment.source) || 0
    const withinSourceBudget = !isOptionalBudgetSource(fragment.source) || usedBySource + fragment.tokenEstimate <= sourceBudget
    const withinInputBudget = totalTokens + fragment.tokenEstimate <= policy.inputBudget

    if (withinSourceBudget && withinInputBudget) {
      selected.push({ ...fragment, selectionReason: 'priority_relevance_freshness' })
      sourceUsage.set(fragment.source, usedBySource + fragment.tokenEstimate)
      totalTokens += fragment.tokenEstimate
    } else {
      excluded.push({
        ...fragment,
        selectionReason: withinInputBudget ? 'source_budget_exceeded' : 'input_budget_exceeded',
      })
    }
  }

  return {
    status: 'ready',
    selected,
    excluded,
    inputTokensEstimated: totalTokens,
    baselineInputTokensEstimated,
    outputBudget: policy.outputBudget,
    strategyVersion: policy.version,
  }
}

export function optimizeChatMessages(
  systemPrompt: string,
  messages: TokenOptimizedMessage[],
  policy: TokenPolicy = DEFAULT_TOKEN_POLICY
): TokenPlan & { messages: TokenOptimizedMessage[] } {
  const lastUserIndex = messages.map((message) => message.role).lastIndexOf('user')
  const messageById = new Map<string, TokenOptimizedMessage>()
  const fragments: ContextFragment[] = [createContextFragment({
    id: 'system',
    source: 'system',
    content: systemPrompt,
    relevance: 1,
    priority: Number.MAX_SAFE_INTEGER,
    freshness: Number.MAX_SAFE_INTEGER,
    required: true,
  })]

  messages.forEach((message, index) => {
    const id = `message-${index}`
    messageById.set(id, message)
    fragments.push(createContextFragment({
      id,
      source: index === lastUserIndex ? 'user' : 'history',
      content: message.content,
      relevance: index === lastUserIndex ? 1 : message.role === 'user' ? 0.7 : 0.6,
      priority: index === lastUserIndex ? Number.MAX_SAFE_INTEGER : index,
      freshness: index,
      required: index === lastUserIndex,
    }))
  })

  const plan = planTokenBudget(policy, fragments)
  const selectedIds = new Set(plan.selected.map((fragment) => fragment.id))
  return {
    ...plan,
    messages: [
      { role: 'system', content: systemPrompt },
      ...messages.filter((_, index) => selectedIds.has(`message-${index}`)),
    ],
  }
}
