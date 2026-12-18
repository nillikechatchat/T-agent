import '../../../moonbit/_build/js/release/build/cmd/main/main.js'

type MoonBitDetection = {
  detected: boolean
  severity: 'low' | 'medium' | 'high' | 'critical'
  message: string
  suggestion?: string
}

export type MoonBitReplyVerification = {
  valid: boolean
  severity: 'ok' | 'warn' | 'error'
  issues: string[]
  score: number
}

export type MoonBitLoopRoundSummary = {
  signature: string
  tools: string[]
  outputLengths: number[]
}

export type MoonBitWorkflowPlan = {
  valid: boolean
  error?: string
  layers: string[][]
  flatOrder: string[]
}

export type MoonBitHarnessEvaluation = {
  category:
    | 'code_review'
    | 'debugging'
    | 'api_design'
    | 'research'
    | 'writing'
    | 'general'
  feedback: 'positive' | 'negative' | ''
  risk: 'low' | 'standard' | 'high'
  stage: 'requirements' | 'design' | 'implementation' | 'verification' | 'complete'
  evidenceArtifact: string
  evidenceEvent: string
}

export type MoonBitRouteCandidateMetrics = {
  id: string
  providerId: string
  modelName: string
  taskType: string
  priority: number
  recentCalls: number
  successRate: number
  avgLatencyMs: number
  consecutiveFailures: number
  costPer1kTokens: number
  enabled: boolean
}

export type MoonBitRouteCandidateScore = {
  id: string
  providerId: string
  modelName: string
  score: number
  healthy: boolean
  reason: string
}

export type MoonBitRouteSelection = {
  selectedId: string
  selectedProviderId: string
  selectedModelName: string
  strategy: string
  ranked: MoonBitRouteCandidateScore[]
}

export type MoonBitToolCallRisk = {
  level: 'low' | 'medium' | 'high' | 'critical'
  score: number
  reasons: string[]
  approval: 'none' | 'review' | 'required'
}

type MoonBitConstraintBridge = {
  transition: (from: string, to: string) => boolean
  detectors: (historyJson: string) => string
  detector: (historyJson: string, detectorName: string) => string
  riskScore: (detectionsJson: string) => number
  verifyReply: (reply: string, userMessage: string, toolResultsJson: string) => string
  evaluateLoopProgress: (roundsJson: string, maxRounds: number, roundCount: number) => string
  planWorkflowLayers: (nodeIdsJson: string, edgesJson: string) => string
  evaluateHarnessTrajectory: (
    userInput: string,
    reply: string,
    toolResultsJson: string,
    verificationScore: number,
    verificationValid: boolean
  ) => string
  selectOptimalRoute: (
    candidatesJson: string,
    strategy: string,
    targetTaskType: string
  ) => string
  analyzeToolCall: (toolName: string, argsJson: string) => string
}

declare global {
  var __tagentMoonbitConstraints: MoonBitConstraintBridge | undefined
}

function getMoonBitBridge(): MoonBitConstraintBridge {
  const bridge = globalThis.__tagentMoonbitConstraints
  if (!bridge) {
    throw new Error('MoonBit constraint runtime was not initialized')
  }
  return bridge
}

export function isLegalTransition(from: string, to: string): boolean {
  return getMoonBitBridge().transition(from, to)
}

export function runMoonBitDetectors(history: unknown[]): MoonBitDetection[] {
  const output = getMoonBitBridge().detectors(serializeHistory(history))
  const parsed: unknown = JSON.parse(output)
  if (!Array.isArray(parsed)) {
    throw new Error('MoonBit constraint runtime returned invalid detector output')
  }
  return parsed as MoonBitDetection[]
}

export function runMoonBitDetector(
  name: string,
  history: unknown[]
): MoonBitDetection {
  const output = getMoonBitBridge().detector(serializeHistory(history), name)
  const parsed: unknown = JSON.parse(output)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as MoonBitDetection).detected !== 'boolean'
  ) {
    throw new Error('MoonBit constraint runtime returned invalid detector output')
  }
  return parsed as MoonBitDetection
}

export function moonBitRiskScore(
  detections: Array<{ severity: string }>
): number {
  return getMoonBitBridge().riskScore(JSON.stringify(detections))
}

export function verifyReplyWithMoonBit(
  reply: string,
  userMessage: string,
  toolResults?: Array<{ name: string; success: boolean; output: string }>
): MoonBitReplyVerification {
  const output = getMoonBitBridge().verifyReply(
    reply,
    userMessage,
    JSON.stringify(toolResults ?? [])
  )
  const parsed: unknown = JSON.parse(output)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as MoonBitReplyVerification).valid !== 'boolean'
  ) {
    throw new Error('MoonBit constraint runtime returned invalid verification output')
  }
  return parsed as MoonBitReplyVerification
}

export function evaluateLoopProgressWithMoonBit(
  rounds: MoonBitLoopRoundSummary[],
  maxRounds: number,
  roundCount: number
): string | null {
  const reason = getMoonBitBridge().evaluateLoopProgress(
    JSON.stringify(rounds),
    maxRounds,
    roundCount
  )
  return reason ? reason : null
}

export function planWorkflowLayersWithMoonBit(
  nodeIds: string[],
  edges: Array<{ from: string; to: string }>
): MoonBitWorkflowPlan {
  const output = getMoonBitBridge().planWorkflowLayers(
    JSON.stringify(nodeIds),
    JSON.stringify(edges)
  )
  const parsed: unknown = JSON.parse(output)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as MoonBitWorkflowPlan).valid !== 'boolean'
  ) {
    throw new Error('MoonBit constraint runtime returned invalid workflow plan')
  }
  return parsed as MoonBitWorkflowPlan
}

export function evaluateHarnessTrajectoryWithMoonBit(
  userInput: string,
  reply: string,
  toolResults: Array<{ name: string; success: boolean; output: string }> = [],
  verificationScore = 1.0,
  verificationValid = true
): MoonBitHarnessEvaluation {
  const output = getMoonBitBridge().evaluateHarnessTrajectory(
    userInput,
    reply,
    JSON.stringify(toolResults),
    verificationScore,
    verificationValid
  )
  const parsed: unknown = JSON.parse(output)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    typeof (parsed as MoonBitHarnessEvaluation).category !== 'string'
  ) {
    throw new Error('MoonBit constraint runtime returned invalid harness evaluation')
  }
  return parsed as MoonBitHarnessEvaluation
}

export function selectOptimalRouteWithMoonBit(
  candidates: MoonBitRouteCandidateMetrics[],
  strategy = 'weighted_score',
  targetTaskType = 'general'
): MoonBitRouteSelection {
  const output = getMoonBitBridge().selectOptimalRoute(
    JSON.stringify(candidates),
    strategy,
    targetTaskType
  )
  const parsed: unknown = JSON.parse(output)
  if (
    !parsed ||
    typeof parsed !== 'object' ||
    !Array.isArray((parsed as MoonBitRouteSelection).ranked)
  ) {
    throw new Error('MoonBit constraint runtime returned invalid route selection')
  }
  return parsed as MoonBitRouteSelection
}

export function analyzeToolCallWithMoonBit(
  toolName: string,
  args: unknown
): MoonBitToolCallRisk {
  const output = getMoonBitBridge().analyzeToolCall(
    toolName.slice(0, 128),
    serializeToolArguments(args)
  )
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('MoonBit tool safety runtime returned invalid output')
  }
  const risk = parsed as Partial<MoonBitToolCallRisk>
  const levels: MoonBitToolCallRisk['level'][] = ['low', 'medium', 'high', 'critical']
  if (!levels.includes(risk.level as MoonBitToolCallRisk['level'])) {
    throw new Error('MoonBit tool safety runtime returned invalid risk level')
  }
  if (!Array.isArray(risk.reasons) || !risk.reasons.every((reason) => typeof reason === 'string')) {
    throw new Error('MoonBit tool safety runtime returned invalid reasons')
  }
  const score = Number(risk.score)
  if (!Number.isFinite(score) || score < 0 || score > 1) {
    throw new Error('MoonBit tool safety runtime returned invalid score')
  }
  const approval = risk.approval === 'required' || risk.approval === 'review'
    ? risk.approval
    : 'none'
  return {
    level: risk.level as MoonBitToolCallRisk['level'],
    score,
    reasons: risk.reasons,
    approval,
  }
}

function serializeToolArguments(args: unknown): string {
  try {
    const serialized = JSON.stringify(args ?? {})
    return serialized.length > 32_768 ? serialized.slice(0, 32_768) : serialized
  } catch {
    return JSON.stringify({ serializationError: 'unserializable_arguments' })
  }
}

function serializeHistory(history: unknown[]): string {
  const safeHistory = history.map((value) => {
    if (!value || typeof value !== 'object') return value
    const entry = value as Record<string, unknown>
    const safeEntry: Record<string, unknown> = {}
    for (const key of [
      'state',
      'action',
      'toolName',
      'error',
      'tokensUsed',
      'timestamp',
      'claimedToolCall',
      'claimedResult',
      'taskComplete',
      'responseLength',
      'scopeTags',
    ]) {
      if (entry[key] !== undefined) safeEntry[key] = entry[key]
    }
    if (entry.args !== undefined) {
      try {
        safeEntry.args = JSON.parse(JSON.stringify(entry.args))
      } catch {
        safeEntry.args = undefined
      }
    }
    if (entry.result !== undefined) safeEntry.result = null
    return safeEntry
  })
  return JSON.stringify(safeHistory)
}
