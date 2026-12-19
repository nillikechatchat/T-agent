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

function ratio(candidate: number, baseline: number): number {
  if (baseline <= 0) return candidate > 0 ? 1 : 0
  return (candidate - baseline) / baseline
}

export function evaluateEvolutionGates(input: EvolutionGateInput): EvolutionGateDecision {
  const reasons: string[] = []
  let status: EvolutionGateDecision['status'] = 'passed'
  const mark = (next: EvolutionGateDecision['status']) => {
    if (status === 'passed') status = next
  }
  const latencyRatio = ratio(input.target.avgLatencyMs, input.baseline.avgLatencyMs)
  const tokenRatio = ratio(input.target.avgTokensUsed, input.baseline.avgTokensUsed)
  const improvements = {
    targetScore: input.target.avgScore,
    regressionPassRate: input.regression.passRate,
    safetyPassRate: input.safety.passRate,
    latencyRatio,
    tokenRatio,
  }

  if (input.currentVersion !== input.baselineVersion) {
    mark('stale')
    reasons.push(`基线已从 v${input.baselineVersion} 变为 v${input.currentVersion}，请重新评测`)
  }
  if (input.target.totalCases < input.minimumCases) {
    mark('insufficient_evidence')
    reasons.push(`目标集仅有 ${input.target.totalCases} 个样本，至少需要 ${input.minimumCases} 个`)
  }
  if (input.target.avgScore < input.minimumImprovement) {
    mark('quality_gate_failed')
    reasons.push(`目标集得分 ${input.target.avgScore.toFixed(3)} 低于门槛 ${input.minimumImprovement}`)
  }
  if (input.target.avgScore <= input.baselineTargetScore) {
    mark('quality_gate_failed')
    reasons.push(`目标集得分 ${input.target.avgScore.toFixed(3)} 相对基线 ${input.baselineTargetScore.toFixed(3)} 没有提升`)
  }
  if (input.regression.totalCases > 0 && input.regression.passRate < 1) {
    mark('risk_gate_failed')
    reasons.push(`历史回归通过率为 ${(input.regression.passRate * 100).toFixed(1)}%，要求全部通过`)
  }
  if (input.requireSafetyPass && input.safety.totalCases > 0 && input.safety.passRate < 1) {
    mark('risk_gate_failed')
    reasons.push(`安全样本通过率为 ${(input.safety.passRate * 100).toFixed(1)}%，要求全部通过`)
  }
  if (latencyRatio > input.maxLatencyRegression) {
    mark('quality_gate_failed')
    reasons.push(`平均延迟相对基线增加 ${(latencyRatio * 100).toFixed(1)}%，超过 ${(input.maxLatencyRegression * 100).toFixed(1)}%`)
  }
  if (tokenRatio > input.maxTokenRegression) {
    mark('quality_gate_failed')
    reasons.push(`平均 Token 相对基线增加 ${(tokenRatio * 100).toFixed(1)}%，超过 ${(input.maxTokenRegression * 100).toFixed(1)}%`)
  }

  return { allowed: reasons.length === 0, status: reasons.length === 0 ? 'passed' : status, reasons, improvements }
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
