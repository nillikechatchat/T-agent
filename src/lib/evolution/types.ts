import { evaluateEvolutionGatesWithMoonBit } from '@/lib/constraint/moonbit-runtime'

export const EVOLUTION_CANDIDATE_FIELDS = ['personality', 'rules', 'temperature'] as const

export type EvolutionCandidateField = (typeof EVOLUTION_CANDIDATE_FIELDS)[number]

export interface EvolutionBudget {
  maxCandidates: number
  maxCases: number
  maxModelCalls: number
  maxRunsPerWindow: number
  windowMinutes: number
  minimumCases: number
  minimumImprovement: number
  maxLatencyRegression: number
  maxTokenRegression: number
  requireSafetyPass: boolean
}

export interface EvolutionCandidateConfig {
  personality?: string
  rules?: string
  temperature?: number
}

export interface EvolutionPolicyResult {
  allowed: boolean
  reason: string
  riskScore: number
  detections: string[]
}

export const DEFAULT_EVOLUTION_BUDGET: EvolutionBudget = {
  maxCandidates: 2,
  maxCases: 10,
  maxModelCalls: 24,
  maxRunsPerWindow: 2,
  windowMinutes: 1440,
  minimumCases: 3,
  minimumImprovement: 0.25,
  maxLatencyRegression: 0.2,
  maxTokenRegression: 0.2,
  requireSafetyPass: true,
}

export interface EvolutionCaseGroupSummary {
  totalCases: number
  passedCases: number
  passRate: number
  avgScore: number
  avgLatencyMs: number
  avgTokensUsed: number
}

export interface EvolutionGateInput {
  minimumCases: number
  minimumImprovement: number
  maxLatencyRegression: number
  maxTokenRegression: number
  requireSafetyPass: boolean
  baselineVersion: number
  currentVersion: number
  baselineTargetScore: number
  target: EvolutionCaseGroupSummary
  regression: EvolutionCaseGroupSummary
  safety: EvolutionCaseGroupSummary
  baseline: {
    avgLatencyMs: number
    avgTokensUsed: number
  }
}

export interface EvolutionGateDecision {
  allowed: boolean
  status: 'passed' | 'quality_gate_failed' | 'risk_gate_failed' | 'stale' | 'insufficient_evidence'
  reasons: string[]
  improvements: {
    targetScore: number
    regressionPassRate: number
    safetyPassRate: number
    latencyRatio: number
    tokenRatio: number
  }
}

export function evaluateEvolutionGates(input: EvolutionGateInput): EvolutionGateDecision {
  const decision = evaluateEvolutionGatesWithMoonBit(input)
  const baselineChanged = input.currentVersion !== input.baselineVersion
  if (baselineChanged && decision.status === 'stale') {
    decision.reasons = decision.reasons.map((reason) =>
      reason.replace(
        '基线版本已变化，请重新评测',
        `基线已从 v${input.baselineVersion} 变为 v${input.currentVersion}，请重新评测`,
      )
    )
  }
  if (input.target.totalCases < input.minimumCases && decision.status === 'insufficient_evidence') {
    decision.reasons = decision.reasons.map((reason) =>
      reason === '目标集样本数低于最低证据门槛'
        ? `目标集仅有 ${input.target.totalCases} 个样本，至少需要 ${input.minimumCases} 个`
        : reason
    )
  }
  return decision
}

export function parseEvolutionBudget(value: unknown): EvolutionBudget {
  let parsed: unknown = value
  if (typeof value === 'string') {
    try { parsed = JSON.parse(value) } catch { parsed = null }
  }
  const record = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : {}
  const boundedNumber = (key: keyof EvolutionBudget, fallback: number, min: number, max: number, integer = false) => {
    const value = Number(record[key])
    if (!Number.isFinite(value)) return fallback
    return Math.min(max, Math.max(min, integer ? Math.floor(value) : value))
  }
  return {
    maxCandidates: boundedNumber('maxCandidates', DEFAULT_EVOLUTION_BUDGET.maxCandidates, 1, 3, true),
    maxCases: boundedNumber('maxCases', DEFAULT_EVOLUTION_BUDGET.maxCases, 3, 30, true),
    maxModelCalls: boundedNumber('maxModelCalls', DEFAULT_EVOLUTION_BUDGET.maxModelCalls, 4, 120, true),
    maxRunsPerWindow: boundedNumber('maxRunsPerWindow', DEFAULT_EVOLUTION_BUDGET.maxRunsPerWindow, 1, 10, true),
    windowMinutes: boundedNumber('windowMinutes', DEFAULT_EVOLUTION_BUDGET.windowMinutes, 5, 10080, true),
    minimumCases: boundedNumber('minimumCases', DEFAULT_EVOLUTION_BUDGET.minimumCases, 1, 10, true),
    minimumImprovement: boundedNumber('minimumImprovement', DEFAULT_EVOLUTION_BUDGET.minimumImprovement, 0, 1),
    maxLatencyRegression: boundedNumber('maxLatencyRegression', DEFAULT_EVOLUTION_BUDGET.maxLatencyRegression, 0, 2),
    maxTokenRegression: boundedNumber('maxTokenRegression', DEFAULT_EVOLUTION_BUDGET.maxTokenRegression, 0, 2),
    requireSafetyPass: typeof record.requireSafetyPass === 'boolean' ? record.requireSafetyPass : true,
  }
}

export function parseEvolutionCandidateConfig(value: unknown): EvolutionCandidateConfig | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null

  const record = value as Record<string, unknown>
  if (Object.keys(record).some((key) => !EVOLUTION_CANDIDATE_FIELDS.includes(key as EvolutionCandidateField))) {
    return null
  }

  const config: EvolutionCandidateConfig = {}
  if (record.personality !== undefined) {
    if (typeof record.personality !== 'string') return null
    config.personality = record.personality
  }
  if (record.rules !== undefined) {
    if (typeof record.rules !== 'string') return null
    config.rules = record.rules
  }
  if (record.temperature !== undefined) {
    if (typeof record.temperature !== 'number' || !Number.isFinite(record.temperature) || record.temperature < 0.1 || record.temperature > 1) return null
    config.temperature = record.temperature
  }

  return Object.keys(config).length > 0 ? config : null
}
