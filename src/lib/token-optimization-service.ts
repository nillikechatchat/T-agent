import { createHash } from 'crypto'
import { db } from '@/lib/db'
import {
  DEFAULT_TOKEN_POLICY,
  estimateApiCost,
  type ContextFragment,
  type TokenOptimizationScope,
  type TokenPlan,
  type TokenPolicy,
} from '@/lib/token-optimization'

export interface ResolvedTokenPolicy {
  id: string | null
  policy: TokenPolicy
}

function toTokenPolicy(policy: {
  version: number
  scope: string
  inputBudget: number
  outputBudget: number
  historyBudget: number
  retrievalBudget: number
  skillBudget: number
  toolBudget: number
  fallbackInputBudget: number
  fallbackOutputBudget: number
}): TokenPolicy {
  return {
    version: policy.version,
    scope: policy.scope as TokenOptimizationScope,
    inputBudget: policy.inputBudget,
    outputBudget: policy.outputBudget,
    historyBudget: policy.historyBudget,
    retrievalBudget: policy.retrievalBudget,
    skillBudget: policy.skillBudget,
    toolBudget: policy.toolBudget,
    fallbackInputBudget: policy.fallbackInputBudget,
    fallbackOutputBudget: policy.fallbackOutputBudget,
  }
}

export async function resolveTokenOptimizationPolicy(
  agentId: string | undefined,
  scope: TokenOptimizationScope,
): Promise<ResolvedTokenPolicy> {
  const agentPolicy = agentId
    ? await db.tokenOptimizationPolicy.findFirst({
      where: { agentId, scope, enabled: true },
      orderBy: { version: 'desc' },
    })
    : null
  if (agentPolicy) return { id: agentPolicy.id, policy: toTokenPolicy(agentPolicy) }

  const defaultPolicy = await db.tokenOptimizationPolicy.findFirst({
    where: { agentId: null, scope, enabled: true },
    orderBy: { version: 'desc' },
  })
  if (defaultPolicy) return { id: defaultPolicy.id, policy: toTokenPolicy(defaultPolicy) }

  return { id: null, policy: { ...DEFAULT_TOKEN_POLICY, scope } }
}

function digest(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

export async function recordTokenOptimizationRun(input: {
  policyId: string | null
  policy: TokenPolicy
  plan: TokenPlan
  agentId?: string
  userId?: string
  traceId?: string
  inputActual?: number
  outputActual?: number
  fallbackUsed?: boolean
  qualityStatus?: 'PASS' | 'FAIL' | 'UNAVAILABLE'
  taskTier?: 'routine' | 'high_stakes' | 'creative' | 'deterministic'
  compressionProfile?: 'conservative' | 'balanced' | 'aggressive'
  promptCacheKey?: string
  cachedInputTokens?: number
  cacheWriteTokens?: number
  upgradedFromRunId?: string
  model?: string
}): Promise<void> {
  if (!input.policyId) return

  const inputTokens = input.inputActual ?? input.plan.inputTokensEstimated
  const outputTokens = input.outputActual ?? 0
  const costCents = Math.round(estimateApiCost(input.model, inputTokens, outputTokens) * 100 * 100) / 100

  const run = await db.tokenOptimizationRun.create({
    data: {
      policyId: input.policyId,
      agentId: input.agentId || null,
      userId: input.userId || '',
      traceId: input.traceId || null,
      scope: input.policy.scope,
      policyVersion: input.policy.version,
      inputEstimated: input.plan.inputTokensEstimated,
      savedTokens: Math.max(0, input.plan.baselineInputTokensEstimated - input.plan.inputTokensEstimated),
      fallbackUsed: input.fallbackUsed ?? false,
      inputActual: input.inputActual ?? null,
      outputActual: input.outputActual ?? null,
      qualityStatus: input.qualityStatus ?? 'UNAVAILABLE',
      taskTier: input.taskTier ?? 'routine',
      compressionProfile: input.compressionProfile ?? 'balanced',
      promptCacheKey: input.promptCacheKey ?? null,
      cachedInputTokens: input.cachedInputTokens ?? null,
      cacheWriteTokens: input.cacheWriteTokens ?? null,
      upgradedFromRunId: input.upgradedFromRunId ?? null,
      model: input.model ?? null,
      costCents: costCents > 0 ? costCents : null,
    },
  })
  const fragments = [...input.plan.selected, ...input.plan.excluded]
  if (fragments.length === 0) return
  await db.tokenOptimizationFragment.createMany({
    data: fragments.map((fragment: ContextFragment) => ({
      runId: run.id,
      source: fragment.source,
      tokenEstimate: fragment.tokenEstimate,
      relevance: fragment.relevance,
      priority: fragment.priority,
      selected: input.plan.selected.some((selected) => selected.id === fragment.id),
      selectionReason: fragment.selectionReason || '',
      contentDigest: digest(fragment.content),
    })),
  })
}
