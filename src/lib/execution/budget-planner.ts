// ====================================================
// Budget Planner：自适应预算与复杂度规划层
// 统一同步与流式入口的复杂度评估、Token 预算规划、
// 降级回退策略与工具循环轮次上限计算。
// ====================================================

import { db } from '@/lib/db'
import {
  adaptiveTokenSettings,
  DEFAULT_TOKEN_POLICY,
  fallbackTokenPolicy,
  optimizeChatMessages,
  scaleTokenBudgetByComplexity,
  stablePromptCacheKey,
  type ComplexityTier,
  type TokenCompressionProfile,
  type TokenOptimizationScope,
  type TokenPlan,
  type TokenPolicy,
  type TokenTaskTier,
} from '@/lib/token-optimization'
import { resolveTokenOptimizationPolicy } from '@/lib/token-optimization-service'
import { DEFAULT_TOOL_LOOP_ROUNDS, TOOL_LOOP_ROUND_LIMITS } from '@/lib/tool-loop-progress'
import {
  resolveToolRoundLimit,
  type ChatToolRoundSetting,
} from '@/lib/chat-execution-policy'
import type { RuntimeMessage } from '@/lib/runtime'

export interface ExecutionBudgetPlan {
  policyId: string | null
  policy: TokenPolicy
  complexityAdjustedPolicy: TokenPolicy
  tokenPlan: TokenPlan
  runtimeMessages: RuntimeMessage[]
  fallbackUsed: boolean
  taskTier: TokenTaskTier
  compressionProfile: TokenCompressionProfile
  conversationComplexityTier: ComplexityTier
  maxToolRounds: number
  promptCacheKey: string
}

export interface PlanExecutionBudgetOptions {
  agentId?: string
  conversationId?: string
  tokenScope?: TokenOptimizationScope
  systemPrompt: string
  stablePrefix?: string
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  toolRounds?: ChatToolRoundSetting
}

export async function planExecutionBudget(
  options: PlanExecutionBudgetOptions
): Promise<ExecutionBudgetPlan> {
  const {
    agentId,
    conversationId,
    tokenScope = 'chat',
    systemPrompt,
    stablePrefix,
    messages,
    toolRounds,
  } = options
  const resolvedTokenPolicy = await resolveTokenOptimizationPolicy(agentId, tokenScope).catch(
    () => ({
      id: null,
      policy: { ...DEFAULT_TOKEN_POLICY, scope: tokenScope },
    })
  )

  const lastUserContent =
    [...messages].reverse().find((message) => message.role === 'user')?.content || ''
  const adaptiveSettings = adaptiveTokenSettings(resolvedTokenPolicy.policy, lastUserContent)

  let conversationComplexityTier: ComplexityTier =
    adaptiveSettings.taskTier === 'high_stakes' ? 'complex' : 'simple'
  let complexityAdjustedPolicy = adaptiveSettings.policy

  if (agentId && conversationId) {
    try {
      const conv = await db.conversation.findFirst({
        where: { id: conversationId, agentId },
        select: { complexityTier: true },
      })
      if (conv?.complexityTier) {
        conversationComplexityTier = conv.complexityTier as ComplexityTier
      }
      const toolDepthEstimate = Math.max(1, Math.ceil(messages.length / 4))
      complexityAdjustedPolicy = scaleTokenBudgetByComplexity(
        complexityAdjustedPolicy,
        conversationComplexityTier,
        toolDepthEstimate
      )
    } catch {
      // 复杂度读取失败时回退到自适应默认策略
    }
  }

  const nonSystemMessages = messages.filter((message) => message.role !== 'system')
  let tokenPlan = optimizeChatMessages(
    systemPrompt,
    nonSystemMessages,
    complexityAdjustedPolicy
  )
  let fallbackUsed = false
  if (tokenPlan.status === 'budget_exceeded') {
    tokenPlan = optimizeChatMessages(
      systemPrompt,
      nonSystemMessages,
      fallbackTokenPolicy(complexityAdjustedPolicy)
    )
    fallbackUsed = tokenPlan.status === 'ready'
  }

  const adaptiveToolRounds =
    TOOL_LOOP_ROUND_LIMITS[conversationComplexityTier] || DEFAULT_TOOL_LOOP_ROUNDS
  const maxToolRounds = resolveToolRoundLimit(adaptiveToolRounds, toolRounds)

  return {
    policyId: resolvedTokenPolicy.id,
    policy: adaptiveSettings.policy,
    complexityAdjustedPolicy,
    tokenPlan,
    runtimeMessages: tokenPlan.messages,
    fallbackUsed,
    taskTier: adaptiveSettings.taskTier,
    compressionProfile: adaptiveSettings.compressionProfile,
    conversationComplexityTier,
    maxToolRounds,
    promptCacheKey: stablePromptCacheKey(
      agentId,
      adaptiveSettings.policy.version,
      stablePrefix || systemPrompt
    ),
  }
}
