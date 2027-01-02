import '../../../moonbit/_build/js/release/build/cmd/main/main.js'
import type {
  InboxPatrolPolicyExperimentDecision,
  InboxPatrolPolicyExperimentSelection,
  InboxPatrolPolicyExperimentSignal,
  InboxPatrolPolicyRecommendation,
  InboxPatrolPolicyVersionSignal,
  InboxPatrolPriority,
  InboxPatrolSourceRecommendation,
  InboxPatrolSourceThreshold,
  InboxPatrolThresholdRecommendation,
} from '@/lib/personal-patrol-policy'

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

export type MoonBitEvolutionGateDecision = {
  allowed: boolean
  status:
    | 'passed'
    | 'quality_gate_failed'
    | 'risk_gate_failed'
    | 'stale'
    | 'insufficient_evidence'
  reasons: string[]
  improvements: {
    targetScore: number
    regressionPassRate: number
    safetyPassRate: number
    latencyRatio: number
    tokenRatio: number
  }
}

export type MoonBitEvolutionBudgetPlan = {
  maxTotalCases: number
  candidateLimit: number
  baselineModelCalls: number
  candidateModelCalls: number
  plannedModelCalls: number
}

export type MoonBitEvolutionFlywheelAction =
  | 'wait_running'
  | 'await_approval'
  | 'collect_cases'
  | 'retry'
  | 'up_to_date'
  | 'start_run'

export type MoonBitEvolutionFlywheelDecision = {
  action: MoonBitEvolutionFlywheelAction
  reason: string
  reviewBacklog: number
}

export type MoonBitPersonalWeeklyRiskDecision = {
  riskLevel: 'none' | 'watch' | 'risk'
  reasonCode: '' | 'weekly_drop_risk' | 'weekly_drop_watch' | 'low_completion_rate'
  currentCompletionRate: number
  previousCompletionRate: number
  completionRateDelta: number
}

export type MoonBitPersonalActionCandidate = {
  id: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
  staleMinutes: number
  withinHour: boolean
}

export type MoonBitPersonalDailyPlanInput = {
  density: 'concise' | 'standard' | 'detailed'
  focusMinutes: number
  doneCount: number
  skipCount: number
}

export type MoonBitPersonalDailyPlanAdaptation = {
  density: 'concise' | 'standard' | 'detailed'
  focusMinutes: number
  applied: boolean
  reason: 'skip_streak' | 'done_streak' | 'balanced'
}

export type MoonBitPreferenceEvidenceStatus =
  | 'positive'
  | 'negative'
  | 'mixed'
  | 'insufficient'

export type MoonBitPreferenceEvidenceItem = {
  id: string
  supports: number
  contradicts: number
  explicit: boolean
}

export type MoonBitPreferenceEvidenceScore = {
  id: string
  supports: number
  contradicts: number
  total: number
  supportRate: number
  confidence: number
  status: MoonBitPreferenceEvidenceStatus
  needsClarification: boolean
}

export type MoonBitPreferenceReplayVerdict =
  | 'promising'
  | 'not_beneficial'
  | 'inconclusive'
  | 'insufficient'

export type MoonBitPreferenceReplayRecommendation = 'suggest' | 'clarify' | 'hold'

export type MoonBitPreferenceReplayInput = {
  policyKind: string
  policyScores: number[]
  baselineScores: number[]
  matchedDays: number
  mismatchDays: number
}

export type MoonBitPreferenceReplayEvaluation = {
  policyKind: string
  judgedDays: number
  matchedDays: number
  mismatchDays: number
  policyEstimatedRate: number
  baselineActualRate: number
  uplift: number
  lowerBound: number
  upperBound: number
  verdict: MoonBitPreferenceReplayVerdict
  reasonCode: string
  recommendation: MoonBitPreferenceReplayRecommendation
  confidence: number
}

export type MoonBitGoalAdvanceGate = 'allow' | 'confirm' | 'block'

export type MoonBitGoalAdvanceGateInput = {
  goalId: string
  replayVerdict: string
  replayConfidence: number
  recentFailureStreak: number
  judgedAttempts: number
  failedAttempts: number
  successRate: number
}

export type MoonBitGoalAdvanceGateDecision = {
  goalId: string
  gate: MoonBitGoalAdvanceGate
  reasonCode: string
  confidence: number
  suppressed: boolean
}

export type MoonBitExplorationBudgetStatus =
  | 'cautious'
  | 'neutral'
  | 'exploratory'

export type MoonBitExplorationBudgetInput = {
  preferenceHold: number
  preferencePromising: number
  preferenceClarify: number
  goalSuppressed: number
  goalPromising: number
  goalConfirm: number
}

export type MoonBitExplorationBudgetDecision = {
  percent: number
  status: MoonBitExplorationBudgetStatus
  reasonCode: string
  negativeSignals: number
  positiveSignals: number
  uncertainSignals: number
}

export type MoonBitReminderCadenceGate = 'allow' | 'confirm' | 'block'

export type MoonBitReminderCadenceGateInput = {
  replayVerdict: string
  replayConfidence: number
  judgedDays: number
  matchedDays: number
  mismatchDays: number
  requestedCadenceWeeks: number
  lowFrequencyNote: boolean
}

export type MoonBitReminderCadenceGateDecision = {
  cadenceWeeks: number
  gate: MoonBitReminderCadenceGate
  reasonCode: string
  confidence: number
  reduced: boolean
}

export type MoonBitInboxPushCandidate = {
  id: string
  priority: string
  source?: string
  action?: string
  dueWithinHour?: boolean
  escalated?: boolean
  duplicate?: boolean
}

export type MoonBitInboxPushAlert = {
  id: string
  score: number
  reason: string
}

export type MoonBitTriagePushItem = {
  id: string
  priority: string
  action: string
  duplicate?: boolean
}

export type MoonBitTriagePushResult = {
  id: string
  score: number
  reason: string
}

export type MoonBitPatrolTriageCandidate = {
  id: string
  priority: string
  untriaged?: boolean
  stale?: boolean
  dueSoon?: boolean
}

export type MoonBitPatrolPendingItem = {
  id: string
  priority: string
  action: string
  duplicate?: boolean
  source?: string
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
  evaluateEvolutionGates: (inputJson: string) => string
  planEvolutionBudget: (
    maxCandidates: number,
    maxCases: number,
    maxModelCalls: number,
    minimumCases: number,
    selectedCases: number
  ) => string
  evaluateEvolutionFlywheel: (inputJson: string) => string
  assessPersonalWeeklyRisk: (inputJson: string) => string
  rankPersonalActions: (candidatesJson: string) => string
  adaptPersonalDailyPlan: (inputJson: string) => string
  selectInboxPushAlerts: (candidatesJson: string, limit: number) => string
  selectTriagePushResults: (itemsJson: string, limit: number) => string
  selectPatrolTriageIds: (candidatesJson: string, limit: number) => string
  selectPatrolPending: (itemsJson: string, limit: number) => string
  selectPatrolAutoApply: (
    itemsJson: string,
    archiveMinPriority: string,
    taskMinPriority: string,
    sourceThresholdsJson: string,
    allowArchive: boolean,
    allowTask: boolean,
    limit: number
  ) => string
  recommendPatrolPolicy: (inputJson: string) => string
  evaluatePatrolPolicyVersions: (inputJson: string) => string
  evaluatePatrolExperiment: (inputJson: string) => string
  selectPatrolExperimentCandidate: (inputJson: string) => string
  scorePreferenceEvidence: (inputJson: string) => string
  evaluatePreferenceReplay: (inputJson: string) => string
  selectGoalAdvanceGate: (inputJson: string) => string
  deriveExplorationBudget: (inputJson: string) => string
  selectReminderCadenceGate: (inputJson: string) => string
  estimateTokens: (content: string) => number
  checkCommandSafety: (command: string) => string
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

/** 判断确定性内核是否已加载；安全关键调用不得把未加载状态误判为通过。 */
export function isMoonBitRuntimeReady(): boolean {
  return Boolean(globalThis.__tagentMoonbitConstraints)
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

export function evaluateEvolutionGatesWithMoonBit<T>(
  input: T
): MoonBitEvolutionGateDecision {
  const output = getMoonBitBridge().evaluateEvolutionGates(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('MoonBit evolution runtime returned invalid gate output')
  }
  const decision = parsed as Partial<MoonBitEvolutionGateDecision>
  const statuses: MoonBitEvolutionGateDecision['status'][] = [
    'passed',
    'quality_gate_failed',
    'risk_gate_failed',
    'stale',
    'insufficient_evidence',
  ]
  if (
    typeof decision.allowed !== 'boolean' ||
    !statuses.includes(decision.status as MoonBitEvolutionGateDecision['status']) ||
    !Array.isArray(decision.reasons) ||
    !decision.reasons.every((reason) => typeof reason === 'string')
  ) {
    throw new Error('MoonBit evolution runtime returned invalid gate fields')
  }
  return decision as MoonBitEvolutionGateDecision
}

export function planEvolutionBudgetWithMoonBit(
  maxCandidates: number,
  maxCases: number,
  maxModelCalls: number,
  minimumCases: number,
  selectedCases: number
): MoonBitEvolutionBudgetPlan {
  const output = getMoonBitBridge().planEvolutionBudget(
    Math.trunc(maxCandidates),
    Math.trunc(maxCases),
    Math.trunc(maxModelCalls),
    Math.trunc(minimumCases),
    Math.trunc(selectedCases)
  )
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('MoonBit evolution runtime returned invalid budget output')
  }
  const plan = parsed as Partial<MoonBitEvolutionBudgetPlan>
  const fields: Array<keyof MoonBitEvolutionBudgetPlan> = [
    'maxTotalCases',
    'candidateLimit',
    'baselineModelCalls',
    'candidateModelCalls',
    'plannedModelCalls',
  ]
  for (const field of fields) {
    const value = Number(plan[field])
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`MoonBit evolution runtime returned invalid ${field}`)
    }
  }
  return plan as MoonBitEvolutionBudgetPlan
}

export function evaluateEvolutionFlywheelWithMoonBit(
  input: Record<string, unknown>
): MoonBitEvolutionFlywheelDecision {
  const output = getMoonBitBridge().evaluateEvolutionFlywheel(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  const decision = parsed as Partial<MoonBitEvolutionFlywheelDecision>
  const actions: MoonBitEvolutionFlywheelAction[] = [
    'wait_running',
    'await_approval',
    'collect_cases',
    'retry',
    'up_to_date',
    'start_run',
  ]
  if (
    !actions.includes(decision.action as MoonBitEvolutionFlywheelAction) ||
    typeof decision.reason !== 'string' ||
    !Number.isInteger(decision.reviewBacklog)
  ) {
    throw new Error('MoonBit evolution runtime returned invalid flywheel decision')
  }
  return decision as MoonBitEvolutionFlywheelDecision
}

export function assessPersonalWeeklyRiskWithMoonBit(input: {
  currentDone: number
  currentSkipped: number
  previousDone: number
  previousSkipped: number
}): MoonBitPersonalWeeklyRiskDecision {
  const output = getMoonBitBridge().assessPersonalWeeklyRisk(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('MoonBit personal runtime returned invalid weekly risk output')
  }
  const decision = parsed as Partial<MoonBitPersonalWeeklyRiskDecision>
  const levels: MoonBitPersonalWeeklyRiskDecision['riskLevel'][] = ['none', 'watch', 'risk']
  const reasons: MoonBitPersonalWeeklyRiskDecision['reasonCode'][] = [
    '',
    'weekly_drop_risk',
    'weekly_drop_watch',
    'low_completion_rate',
  ]
  const numbers: Array<
    'currentCompletionRate' | 'previousCompletionRate' | 'completionRateDelta'
  > = ['currentCompletionRate', 'previousCompletionRate', 'completionRateDelta']
  if (
    !levels.includes(decision.riskLevel as MoonBitPersonalWeeklyRiskDecision['riskLevel'])
    || !reasons.includes(decision.reasonCode as MoonBitPersonalWeeklyRiskDecision['reasonCode'])
    || numbers.some((field) => !Number.isFinite(Number(decision[field])))
  ) {
    throw new Error('MoonBit personal runtime returned invalid weekly risk fields')
  }
  return {
    riskLevel: decision.riskLevel as MoonBitPersonalWeeklyRiskDecision['riskLevel'],
    reasonCode: decision.reasonCode as MoonBitPersonalWeeklyRiskDecision['reasonCode'],
    currentCompletionRate: Number(decision.currentCompletionRate),
    previousCompletionRate: Number(decision.previousCompletionRate),
    completionRateDelta: Number(decision.completionRateDelta),
  }
}

export function rankPersonalActionsWithMoonBit(
  candidates: MoonBitPersonalActionCandidate[]
): string[] {
  const output = getMoonBitBridge().rankPersonalActions(JSON.stringify(candidates))
  const parsed: unknown = JSON.parse(output)
  if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === 'string')) {
    throw new Error('MoonBit personal runtime returned invalid action ranking')
  }
  return parsed as string[]
}

export function adaptPersonalDailyPlanWithMoonBit(
  input: MoonBitPersonalDailyPlanInput
): MoonBitPersonalDailyPlanAdaptation {
  const output = getMoonBitBridge().adaptPersonalDailyPlan(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('MoonBit personal runtime returned invalid daily plan adaptation')
  }
  const adaptation = parsed as Partial<MoonBitPersonalDailyPlanAdaptation>
  const densities: MoonBitPersonalDailyPlanAdaptation['density'][] = ['concise', 'standard', 'detailed']
  const reasons: MoonBitPersonalDailyPlanAdaptation['reason'][] = ['skip_streak', 'done_streak', 'balanced']
  if (
    !densities.includes(adaptation.density as MoonBitPersonalDailyPlanAdaptation['density'])
    || !reasons.includes(adaptation.reason as MoonBitPersonalDailyPlanAdaptation['reason'])
    || !Number.isFinite(Number(adaptation.focusMinutes))
    || typeof adaptation.applied !== 'boolean'
  ) {
    throw new Error('MoonBit personal runtime returned invalid daily plan adaptation fields')
  }
  return {
    density: adaptation.density as MoonBitPersonalDailyPlanAdaptation['density'],
    focusMinutes: Number(adaptation.focusMinutes),
    applied: adaptation.applied,
    reason: adaptation.reason as MoonBitPersonalDailyPlanAdaptation['reason'],
  }
}

export function selectInboxPushAlertsWithMoonBit(
  candidates: MoonBitInboxPushCandidate[],
  limit: number
): MoonBitInboxPushAlert[] {
  const output = getMoonBitBridge().selectInboxPushAlerts(JSON.stringify(candidates), limit)
  const parsed: unknown = JSON.parse(output)
  return parseMoonBitPushSelection<MoonBitInboxPushAlert>(parsed, 'inbox push alert')
}

export function selectTriagePushResultsWithMoonBit(
  items: MoonBitTriagePushItem[],
  limit: number
): MoonBitTriagePushResult[] {
  const output = getMoonBitBridge().selectTriagePushResults(JSON.stringify(items), limit)
  const parsed: unknown = JSON.parse(output)
  return parseMoonBitPushSelection<MoonBitTriagePushResult>(parsed, 'triage push result')
}

export function selectPatrolTriageIdsWithMoonBit(
  candidates: MoonBitPatrolTriageCandidate[],
  limit: number
): string[] {
  const output = getMoonBitBridge().selectPatrolTriageIds(JSON.stringify(candidates), limit)
  const parsed: unknown = JSON.parse(output)
  if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === 'string')) {
    throw new Error('MoonBit personal runtime returned invalid patrol triage selection')
  }
  return parsed as string[]
}

export function selectPatrolPendingWithMoonBit(
  items: MoonBitPatrolPendingItem[],
  limit: number
): MoonBitTriagePushResult[] {
  const output = getMoonBitBridge().selectPatrolPending(JSON.stringify(items), limit)
  const parsed: unknown = JSON.parse(output)
  return parseMoonBitPushSelection<MoonBitTriagePushResult>(parsed, 'patrol pending selection')
}

export function selectPatrolAutoApplyWithMoonBit(
  items: MoonBitPatrolPendingItem[],
  archiveMinPriority: string,
  taskMinPriority: string,
  sourceThresholds: InboxPatrolSourceThreshold[],
  allowArchive: boolean,
  allowTask: boolean,
  limit: number
): string[] {
  const output = getMoonBitBridge().selectPatrolAutoApply(
    JSON.stringify(items),
    archiveMinPriority,
    taskMinPriority,
    JSON.stringify(sourceThresholds),
    allowArchive,
    allowTask,
    limit
  )
  const parsed: unknown = JSON.parse(output)
  if (!Array.isArray(parsed) || !parsed.every((id) => typeof id === 'string')) {
    throw new Error('MoonBit personal runtime returned invalid patrol auto-apply selection')
  }
  return parsed as string[]
}

export function recommendPatrolPolicyWithMoonBit(input: {
  autoEnabled: boolean
  currentMinPriority: string
  archiveApplied: number
  taskApplied: number
  archiveWaiting: number
  taskWaiting: number
  currentAutoArchive: boolean
  currentAutoTask: boolean
  currentArchiveMinPriority: string
  currentTaskMinPriority: string
  currentSourceThresholds: InboxPatrolSourceThreshold[]
  sourceStats: Array<{ source: string; applied: number; waiting: number }>
}): InboxPatrolPolicyRecommendation {
  const output = getMoonBitBridge().recommendPatrolPolicy(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid patrol policy recommendation')
  }
  const record = parsed as Record<string, unknown>
  if (
    !isInboxPatrolPriority(record.minPriority)
    || !isInboxPatrolPriority(record.currentMinPriority)
    || typeof record.reasonCode !== 'string'
    || !Number.isFinite(Number(record.confidence))
    || typeof record.autoArchive !== 'boolean'
    || typeof record.autoTask !== 'boolean'
    || typeof record.currentAutoArchive !== 'boolean'
    || typeof record.currentAutoTask !== 'boolean'
  ) {
    throw new Error('MoonBit personal runtime returned invalid patrol policy recommendation fields')
  }
  return {
    minPriority: record.minPriority,
    currentMinPriority: record.currentMinPriority,
    reasonCode: record.reasonCode,
    confidence: Math.min(100, Math.max(0, Math.round(Number(record.confidence)))),
    autoArchive: record.autoArchive,
    autoTask: record.autoTask,
    currentAutoArchive: record.currentAutoArchive,
    currentAutoTask: record.currentAutoTask,
    archive: parsePatrolThresholdRecommendation(
      record.archive,
      'archive policy threshold'
    ),
    task: parsePatrolThresholdRecommendation(
      record.task,
      'task policy threshold'
    ),
    sources: parsePatrolSourceRecommendations(record.sources),
    sourceMinPriority: parsePatrolSourceThresholds(record.sourceMinPriority),
  }
}

const INBOX_PATROL_VERSION_STATUSES = [
  'insufficient_data',
  'stable',
  'improving',
  'regressed',
] as const

export function evaluatePatrolPolicyVersionsWithMoonBit(input: {
  currentVersion: number
  stats: Array<{
    version: number
    runs: number
    autoApplied: number
    manualApplied: number
    waiting: number
    failed: number
  }>
}): InboxPatrolPolicyVersionSignal {
  const output = getMoonBitBridge().evaluatePatrolPolicyVersions(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid patrol policy evaluation')
  }
  const record = parsed as Record<string, unknown>
  if (
    typeof record.status !== 'string'
    || !(INBOX_PATROL_VERSION_STATUSES as readonly string[]).includes(record.status)
    || typeof record.reasonCode !== 'string'
    || !Number.isFinite(Number(record.confidence))
    || !Number.isFinite(Number(record.currentVersion))
    || !Number.isFinite(Number(record.baselineVersion))
    || !Number.isFinite(Number(record.currentAdoptionRate))
    || !Number.isFinite(Number(record.baselineAdoptionRate))
    || !Number.isFinite(Number(record.currentQualityScore))
    || !Number.isFinite(Number(record.baselineQualityScore))
    || !Number.isFinite(Number(record.qualityDelta))
    || !Number.isFinite(Number(record.delta))
    || !Number.isFinite(Number(record.rollbackVersion))
  ) {
    throw new Error('MoonBit personal runtime returned invalid patrol policy evaluation fields')
  }
  const baselineVersion = Math.floor(Number(record.baselineVersion))
  const rollbackVersion = Math.floor(Number(record.rollbackVersion))
  return {
    status: record.status as InboxPatrolPolicyVersionSignal['status'],
    reasonCode: record.reasonCode,
    confidence: Math.min(100, Math.max(0, Math.round(Number(record.confidence)))),
    currentVersion: Math.max(1, Math.floor(Number(record.currentVersion))),
    baselineVersion: baselineVersion > 0 ? baselineVersion : null,
    currentAdoptionRate: Math.min(100, Math.max(
      0,
      Math.round(Number(record.currentAdoptionRate))
    )),
    baselineAdoptionRate: baselineVersion > 0
      ? Math.min(100, Math.max(0, Math.round(Number(record.baselineAdoptionRate))))
      : null,
    currentQualityScore: Math.min(100, Math.max(
      0,
      Math.round(Number(record.currentQualityScore))
    )),
    baselineQualityScore: baselineVersion > 0
      ? Math.min(100, Math.max(0, Math.round(Number(record.baselineQualityScore))))
      : null,
    qualityDelta: baselineVersion > 0 ? Math.round(Number(record.qualityDelta)) : null,
    delta: baselineVersion > 0 ? Math.round(Number(record.delta)) : null,
    rollbackVersion: rollbackVersion > 0 ? rollbackVersion : null,
  }
}

const INBOX_PATROL_EXPERIMENT_DECISIONS: readonly InboxPatrolPolicyExperimentDecision[] = [
  'keep_running',
  'adopt',
  'discard',
]

export function evaluatePatrolPolicyExperimentWithMoonBit(input: {
  experimentId: string
  elapsedDays: number
  maxDurationDays: number
  stats: Array<{
    arm: 'control' | 'candidate'
    runs: number
    autoApplied: number
    manualApplied: number
    waiting: number
    failed: number
  }>
}): InboxPatrolPolicyExperimentSignal {
  const output = getMoonBitBridge().evaluatePatrolExperiment(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid patrol experiment evaluation')
  }
  const record = parsed as Record<string, unknown>
  if (
    typeof record.experimentId !== 'string'
    || typeof record.status !== 'string'
    || !(INBOX_PATROL_VERSION_STATUSES as readonly string[]).includes(record.status)
    || typeof record.decision !== 'string'
    || !(INBOX_PATROL_EXPERIMENT_DECISIONS as readonly string[]).includes(record.decision)
    || typeof record.reasonCode !== 'string'
    || !Number.isFinite(Number(record.confidence))
    || !Number.isFinite(Number(record.elapsedDays))
    || !Number.isFinite(Number(record.maxDurationDays))
    || !Number.isFinite(Number(record.remainingDays))
    || typeof record.expired !== 'boolean'
    || !Number.isFinite(Number(record.controlAdoptionRate))
    || !Number.isFinite(Number(record.candidateAdoptionRate))
    || !Number.isFinite(Number(record.controlQualityScore))
    || !Number.isFinite(Number(record.candidateQualityScore))
    || !Number.isFinite(Number(record.adoptionDelta))
    || !Number.isFinite(Number(record.qualityDelta))
  ) {
    throw new Error('MoonBit personal runtime returned invalid patrol experiment evaluation fields')
  }
  return {
    experimentId: record.experimentId,
    status: record.status as InboxPatrolPolicyExperimentSignal['status'],
    decision: record.decision as InboxPatrolPolicyExperimentDecision,
    reasonCode: record.reasonCode,
    confidence: Math.min(100, Math.max(0, Math.round(Number(record.confidence)))),
    elapsedDays: Math.max(0, Math.round(Number(record.elapsedDays))),
    maxDurationDays: Math.max(1, Math.round(Number(record.maxDurationDays))),
    remainingDays: Math.max(0, Math.round(Number(record.remainingDays))),
    expired: record.expired,
    controlAdoptionRate: Math.min(100, Math.max(
      0,
      Math.round(Number(record.controlAdoptionRate))
    )),
    candidateAdoptionRate: Math.min(100, Math.max(
      0,
      Math.round(Number(record.candidateAdoptionRate))
    )),
    controlQualityScore: Math.min(100, Math.max(
      0,
      Math.round(Number(record.controlQualityScore))
    )),
    candidateQualityScore: Math.min(100, Math.max(
      0,
      Math.round(Number(record.candidateQualityScore))
    )),
    adoptionDelta: Math.round(Number(record.adoptionDelta)),
    qualityDelta: Math.round(Number(record.qualityDelta)),
  }
}

const INBOX_PATROL_EXPERIMENT_SERIES_ACTIONS = [
  'continue',
  'switch',
  'promote',
  'stop',
] as const

export type MoonBitPatrolExperimentCandidateInput = {
  candidateId: string
  runs: number
  autoApplied: number
  manualApplied: number
  waiting: number
  failed: number
}

export type MoonBitPatrolExperimentSelectionInput = {
  experimentId: string
  elapsedDays: number
  maxDurationDays: number
  minRunsPerCandidate?: number
  currentCandidateId?: string
  control: {
    runs: number
    autoApplied: number
    manualApplied: number
    waiting: number
    failed: number
  }
  candidates: MoonBitPatrolExperimentCandidateInput[]
  history?: MoonBitPatrolCandidateHistoryInput[]
  explorationBudgetPercent?: number
  contexts?: MoonBitPatrolCandidateContextInput[]
}

export type MoonBitPatrolCandidateHistoryInput = {
  candidateId: string
  family?: string
  fingerprint: string
  status: 'adopted' | 'discarded'
  adoptedVersion: number
  rejected: boolean
  sample: number
  qualityScore: number
}

export type MoonBitPatrolCandidateContextInput = {
  candidateId: string
  family: string
  fingerprint: string
}

export function selectPatrolPolicyExperimentCandidateWithMoonBit(
  input: MoonBitPatrolExperimentSelectionInput
): InboxPatrolPolicyExperimentSelection {
  const output = getMoonBitBridge().selectPatrolExperimentCandidate(
    JSON.stringify({
      ...input,
      minRunsPerCandidate: input.minRunsPerCandidate ?? 4,
      currentCandidateId: input.currentCandidateId ?? '',
      history: input.history ?? [],
      explorationBudgetPercent: input.explorationBudgetPercent ?? 100,
      contexts: input.contexts ?? [],
    })
  )
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid patrol experiment selection')
  }
  const record = parsed as Record<string, unknown>
  const numericFields = [
    'confidence',
    'elapsedDays',
    'maxDurationDays',
    'remainingDays',
    'controlAdoptionRate',
    'controlQualityScore',
    'selectedAdoptionRate',
    'selectedQualityScore',
    'selectedAdoptionDelta',
    'selectedQualityDelta',
    'recommendedAdoptionRate',
    'recommendedQualityScore',
    'recommendedAdoptionDelta',
    'recommendedQualityDelta',
    'exploredCandidates',
    'totalCandidates',
    'explorationBudgetPercent',
    'calibrationFingerprints',
    'calibrationKnownFingerprints',
    'calibrationAdopted',
    'calibrationRejected',
    'calibrationEvidence',
    'calibrationPriorQuality',
    'calibrationPriorWeight',
  ] as const
  if (
    typeof record.experimentId !== 'string'
    || !(INBOX_PATROL_EXPERIMENT_SERIES_ACTIONS as readonly string[]).includes(
      String(record.action)
    )
    || typeof record.status !== 'string'
    || !(INBOX_PATROL_VERSION_STATUSES as readonly string[]).includes(record.status)
    || typeof record.reasonCode !== 'string'
    || typeof record.expired !== 'boolean'
    || typeof record.earlyConverged !== 'boolean'
    || typeof record.currentCandidateId !== 'string'
    || typeof record.selectedCandidateId !== 'string'
    || typeof record.recommendedCandidateId !== 'string'
    || typeof record.calibrationStatus !== 'string'
    || typeof record.calibrationReasonCode !== 'string'
    || numericFields.some((field) => !Number.isFinite(Number(record[field])))
    || !Array.isArray(record.evaluations)
  ) {
    throw new Error('MoonBit personal runtime returned invalid patrol experiment selection fields')
  }
  const evaluations = record.evaluations.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('MoonBit personal runtime returned invalid patrol candidate evaluation')
    }
    const candidate = entry as Record<string, unknown>
    const candidateFields = [
      'runs',
      'sample',
      'adoptionRate',
      'qualityScore',
      'adoptionDelta',
      'qualityDelta',
      'banditScore',
    ] as const
    if (
      typeof candidate.candidateId !== 'string'
      || !candidate.candidateId
      || candidateFields.some((field) => !Number.isFinite(Number(candidate[field])))
    ) {
      throw new Error('MoonBit personal runtime returned invalid patrol candidate evaluation fields')
    }
    return {
      candidateId: candidate.candidateId,
      runs: Math.max(0, Math.round(Number(candidate.runs))),
      sample: Math.max(0, Math.round(Number(candidate.sample))),
      adoptionRate: Math.min(100, Math.max(0, Math.round(Number(candidate.adoptionRate)))),
      qualityScore: Math.min(100, Math.max(0, Math.round(Number(candidate.qualityScore)))),
      adoptionDelta: Math.round(Number(candidate.adoptionDelta)),
      qualityDelta: Math.round(Number(candidate.qualityDelta)),
      banditScore: Math.round(Number(candidate.banditScore)),
      family: typeof candidate.family === 'string' ? candidate.family : '',
      historySource: typeof candidate.historySource === 'string'
        ? candidate.historySource
        : 'none',
      historyStatus: typeof candidate.historyStatus === 'string'
        ? candidate.historyStatus
        : '',
    }
  })
  const action = record.action as InboxPatrolPolicyExperimentSelection['action']
  const decision: InboxPatrolPolicyExperimentDecision = action === 'promote'
    ? 'adopt'
    : action === 'stop'
      ? 'discard'
      : 'keep_running'
  const recommendedCandidateId = record.recommendedCandidateId
  const selectedCandidateId = record.selectedCandidateId
  const focus = evaluations.find(
    (entry) => entry.candidateId === recommendedCandidateId
  ) ?? evaluations.find(
    (entry) => entry.candidateId === selectedCandidateId
  ) ?? [...evaluations].sort((left, right) => right.banditScore - left.banditScore)[0]
  const clampPercent = (value: unknown) => Math.min(
    100,
    Math.max(0, Math.round(Number(value)))
  )
  return {
    experimentId: record.experimentId,
    status: record.status as InboxPatrolPolicyExperimentSignal['status'],
    decision,
    reasonCode: record.reasonCode,
    confidence: clampPercent(record.confidence),
    elapsedDays: Math.max(0, Math.round(Number(record.elapsedDays))),
    maxDurationDays: Math.max(1, Math.round(Number(record.maxDurationDays))),
    remainingDays: Math.max(0, Math.round(Number(record.remainingDays))),
    expired: record.expired,
    controlAdoptionRate: clampPercent(record.controlAdoptionRate),
    candidateAdoptionRate: focus?.adoptionRate ?? clampPercent(record.selectedAdoptionRate),
    controlQualityScore: clampPercent(record.controlQualityScore),
    candidateQualityScore: focus?.qualityScore ?? clampPercent(record.selectedQualityScore),
    adoptionDelta: focus?.adoptionDelta ?? Math.round(Number(record.selectedAdoptionDelta)),
    qualityDelta: focus?.qualityDelta ?? Math.round(Number(record.selectedQualityDelta)),
    action,
    earlyConverged: record.earlyConverged,
    explorationBudgetPercent: Math.min(
      150,
      Math.max(50, Math.round(Number(record.explorationBudgetPercent)))
    ),
    currentCandidateId: record.currentCandidateId,
    selectedCandidateId,
    recommendedCandidateId,
    selectedAdoptionRate: clampPercent(record.selectedAdoptionRate),
    selectedQualityScore: clampPercent(record.selectedQualityScore),
    selectedAdoptionDelta: Math.round(Number(record.selectedAdoptionDelta)),
    selectedQualityDelta: Math.round(Number(record.selectedQualityDelta)),
    recommendedAdoptionRate: clampPercent(record.recommendedAdoptionRate),
    recommendedQualityScore: clampPercent(record.recommendedQualityScore),
    recommendedAdoptionDelta: Math.round(Number(record.recommendedAdoptionDelta)),
    recommendedQualityDelta: Math.round(Number(record.recommendedQualityDelta)),
    exploredCandidates: Math.max(0, Math.round(Number(record.exploredCandidates))),
    totalCandidates: Math.max(0, Math.round(Number(record.totalCandidates))),
    calibration: {
      fingerprints: Math.max(0, Math.round(Number(record.calibrationFingerprints))),
      knownFingerprints: Math.max(0, Math.round(Number(record.calibrationKnownFingerprints))),
      adopted: Math.max(0, Math.round(Number(record.calibrationAdopted))),
      rejected: Math.max(0, Math.round(Number(record.calibrationRejected))),
      evidence: Math.max(0, Math.round(Number(record.calibrationEvidence))),
      priorQuality: clampPercent(record.calibrationPriorQuality),
      priorWeight: clampPercent(record.calibrationPriorWeight),
      status: record.calibrationStatus,
      reasonCode: record.calibrationReasonCode,
    },
    evaluations,
  }
}

const PREFERENCE_EVIDENCE_STATUSES: readonly MoonBitPreferenceEvidenceStatus[] = [
  'positive',
  'negative',
  'mixed',
  'insufficient',
]

export function scorePersonalPreferenceEvidenceWithMoonBit(
  items: MoonBitPreferenceEvidenceItem[]
): MoonBitPreferenceEvidenceScore[] {
  const output = getMoonBitBridge().scorePreferenceEvidence(JSON.stringify({ items }))
  const parsed: unknown = JSON.parse(output)
  if (!Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid preference evidence scores')
  }
  return parsed.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('MoonBit personal runtime returned invalid preference evidence score')
    }
    const record = entry as Record<string, unknown>
    const numericFields = ['supports', 'contradicts', 'total', 'supportRate', 'confidence'] as const
    if (
      typeof record.id !== 'string'
      || !record.id
      || !(PREFERENCE_EVIDENCE_STATUSES as readonly string[]).includes(String(record.status))
      || typeof record.needsClarification !== 'boolean'
      || numericFields.some((field) => !Number.isFinite(Number(record[field])))
    ) {
      throw new Error('MoonBit personal runtime returned invalid preference evidence score fields')
    }
    return {
      id: record.id,
      supports: Math.max(0, Math.round(Number(record.supports))),
      contradicts: Math.max(0, Math.round(Number(record.contradicts))),
      total: Math.max(0, Math.round(Number(record.total))),
      supportRate: Math.min(100, Math.max(0, Math.round(Number(record.supportRate)))),
      confidence: Math.min(100, Math.max(0, Math.round(Number(record.confidence)))),
      status: record.status as MoonBitPreferenceEvidenceStatus,
      needsClarification: record.needsClarification,
    }
  })
}

const PREFERENCE_REPLAY_VERDICTS: readonly MoonBitPreferenceReplayVerdict[] = [
  'promising',
  'not_beneficial',
  'inconclusive',
  'insufficient',
]

const PREFERENCE_REPLAY_RECOMMENDATIONS: readonly MoonBitPreferenceReplayRecommendation[] = [
  'suggest',
  'clarify',
  'hold',
]

export function evaluatePersonalPreferenceReplayWithMoonBit(
  input: MoonBitPreferenceReplayInput
): MoonBitPreferenceReplayEvaluation {
  const output = getMoonBitBridge().evaluatePreferenceReplay(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid preference replay evaluation')
  }
  const record = parsed as Record<string, unknown>
  const numericFields = [
    'judgedDays',
    'matchedDays',
    'mismatchDays',
    'policyEstimatedRate',
    'baselineActualRate',
    'uplift',
    'lowerBound',
    'upperBound',
    'confidence',
  ] as const
  if (
    typeof record.policyKind !== 'string'
    || typeof record.reasonCode !== 'string'
    || !(PREFERENCE_REPLAY_VERDICTS as readonly string[]).includes(String(record.verdict))
    || !(PREFERENCE_REPLAY_RECOMMENDATIONS as readonly string[]).includes(
      String(record.recommendation)
    )
    || numericFields.some((field) => !Number.isFinite(Number(record[field])))
  ) {
    throw new Error('MoonBit personal runtime returned invalid preference replay fields')
  }
  const clampPercent = (value: number) => Math.min(100, Math.max(0, Math.round(value)))
  return {
    policyKind: record.policyKind,
    judgedDays: Math.max(0, Math.round(Number(record.judgedDays))),
    matchedDays: Math.max(0, Math.round(Number(record.matchedDays))),
    mismatchDays: Math.max(0, Math.round(Number(record.mismatchDays))),
    policyEstimatedRate: clampPercent(Number(record.policyEstimatedRate)),
    baselineActualRate: clampPercent(Number(record.baselineActualRate)),
    uplift: Math.round(Number(record.uplift)),
    lowerBound: Math.round(Number(record.lowerBound)),
    upperBound: Math.round(Number(record.upperBound)),
    verdict: record.verdict as MoonBitPreferenceReplayVerdict,
    reasonCode: record.reasonCode,
    recommendation: record.recommendation as MoonBitPreferenceReplayRecommendation,
    confidence: clampPercent(Number(record.confidence)),
  }
}

const GOAL_ADVANCE_GATES: readonly MoonBitGoalAdvanceGate[] = ['allow', 'confirm', 'block']

export function selectPersonalGoalAdvanceGateWithMoonBit(
  input: MoonBitGoalAdvanceGateInput
): MoonBitGoalAdvanceGateDecision {
  const output = getMoonBitBridge().selectGoalAdvanceGate(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid goal advance gate evaluation')
  }
  const record = parsed as Record<string, unknown>
  if (
    typeof record.goalId !== 'string'
    || typeof record.reasonCode !== 'string'
    || !(GOAL_ADVANCE_GATES as readonly string[]).includes(String(record.gate))
    || !Number.isFinite(Number(record.confidence))
  ) {
    throw new Error('MoonBit personal runtime returned invalid goal advance gate fields')
  }
  return {
    goalId: record.goalId,
    gate: record.gate as MoonBitGoalAdvanceGate,
    reasonCode: record.reasonCode,
    confidence: Math.min(100, Math.max(0, Math.round(Number(record.confidence)))),
    suppressed: record.suppressed === true,
  }
}

const EXPLORATION_BUDGET_STATUSES: readonly MoonBitExplorationBudgetStatus[] = [
  'cautious',
  'neutral',
  'exploratory',
]

export function derivePersonalExplorationBudgetWithMoonBit(
  input: MoonBitExplorationBudgetInput
): MoonBitExplorationBudgetDecision {
  const output = getMoonBitBridge().deriveExplorationBudget(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid exploration budget decision')
  }
  const record = parsed as Record<string, unknown>
  const numericFields = [
    'percent',
    'negativeSignals',
    'positiveSignals',
    'uncertainSignals',
  ] as const
  if (
    !(EXPLORATION_BUDGET_STATUSES as readonly string[]).includes(String(record.status))
    || typeof record.reasonCode !== 'string'
    || numericFields.some((field) => !Number.isFinite(Number(record[field])))
  ) {
    throw new Error('MoonBit personal runtime returned invalid exploration budget fields')
  }
  return {
    percent: Math.min(150, Math.max(50, Math.round(Number(record.percent)))),
    status: record.status as MoonBitExplorationBudgetStatus,
    reasonCode: record.reasonCode,
    negativeSignals: Math.max(0, Math.round(Number(record.negativeSignals))),
    positiveSignals: Math.max(0, Math.round(Number(record.positiveSignals))),
    uncertainSignals: Math.max(0, Math.round(Number(record.uncertainSignals))),
  }
}

const REMINDER_CADENCE_GATES: readonly MoonBitReminderCadenceGate[] = [
  'allow',
  'confirm',
  'block',
]

export function selectPersonalReminderCadenceGateWithMoonBit(
  input: MoonBitReminderCadenceGateInput
): MoonBitReminderCadenceGateDecision {
  const output = getMoonBitBridge().selectReminderCadenceGate(JSON.stringify(input))
  const parsed: unknown = JSON.parse(output)
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('MoonBit personal runtime returned invalid reminder cadence gate')
  }
  const record = parsed as Record<string, unknown>
  if (
    !(REMINDER_CADENCE_GATES as readonly string[]).includes(String(record.gate))
    || typeof record.reasonCode !== 'string'
    || !Number.isFinite(Number(record.cadenceWeeks))
    || !Number.isFinite(Number(record.confidence))
    || typeof record.reduced !== 'boolean'
  ) {
    throw new Error('MoonBit personal runtime returned invalid reminder cadence gate fields')
  }
  return {
    cadenceWeeks: Math.min(2, Math.max(1, Math.round(Number(record.cadenceWeeks)))),
    gate: record.gate as MoonBitReminderCadenceGate,
    reasonCode: record.reasonCode,
    confidence: Math.min(100, Math.max(0, Math.round(Number(record.confidence)))),
    reduced: record.reduced,
  }
}

const INBOX_PATROL_PRIORITY_VALUES: readonly InboxPatrolPriority[] = [
  'urgent',
  'high',
  'medium',
  'low',
]

function isInboxPatrolPriority(value: unknown): value is InboxPatrolPriority {
  return typeof value === 'string'
    && (INBOX_PATROL_PRIORITY_VALUES as readonly string[]).includes(value)
}

function parsePatrolThresholdRecommendation(
  value: unknown,
  label: string
): InboxPatrolThresholdRecommendation {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`MoonBit personal runtime returned invalid ${label}`)
  }
  const record = value as Record<string, unknown>
  if (
    !isInboxPatrolPriority(record.minPriority)
    || !isInboxPatrolPriority(record.currentMinPriority)
    || typeof record.reasonCode !== 'string'
    || !Number.isFinite(Number(record.confidence))
  ) {
    throw new Error(`MoonBit personal runtime returned invalid ${label} fields`)
  }
  return {
    minPriority: record.minPriority,
    currentMinPriority: record.currentMinPriority,
    reasonCode: record.reasonCode,
    confidence: Math.min(100, Math.max(0, Math.round(Number(record.confidence)))),
  }
}

function parsePatrolSourceRecommendations(
  value: unknown
): InboxPatrolSourceRecommendation[] {
  if (!Array.isArray(value)) {
    throw new Error('MoonBit personal runtime returned invalid patrol source recommendations')
  }
  return value.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('MoonBit personal runtime returned invalid patrol source recommendation')
    }
    const record = entry as Record<string, unknown>
    const threshold = parsePatrolThresholdRecommendation(record, 'patrol source recommendation')
    if (
      typeof record.source !== 'string'
      || !record.source
      || !Number.isFinite(Number(record.applied))
      || !Number.isFinite(Number(record.waiting))
    ) {
      throw new Error('MoonBit personal runtime returned invalid patrol source recommendation fields')
    }
    return {
      source: record.source,
      applied: Math.max(0, Math.round(Number(record.applied))),
      waiting: Math.max(0, Math.round(Number(record.waiting))),
      ...threshold,
    }
  })
}

function parsePatrolSourceThresholds(value: unknown): InboxPatrolSourceThreshold[] {
  if (!Array.isArray(value)) {
    throw new Error('MoonBit personal runtime returned invalid patrol source thresholds')
  }
  return value.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error('MoonBit personal runtime returned invalid patrol source threshold')
    }
    const record = entry as Record<string, unknown>
    if (
      typeof record.source !== 'string'
      || !record.source
      || !isInboxPatrolPriority(record.minPriority)
    ) {
      throw new Error('MoonBit personal runtime returned invalid patrol source threshold fields')
    }
    return { source: record.source, minPriority: record.minPriority }
  })
}

function parseMoonBitPushSelection<T extends { id: string; score: number; reason: string }>(
  parsed: unknown,
  label: string
): T[] {
  if (!Array.isArray(parsed)) {
    throw new Error(`MoonBit personal runtime returned invalid ${label} list`)
  }
  return parsed.map((entry) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`MoonBit personal runtime returned invalid ${label} entry`)
    }
    const record = entry as Partial<T>
    if (
      typeof record.id !== 'string'
      || typeof record.reason !== 'string'
      || !Number.isFinite(Number(record.score))
    ) {
      throw new Error(`MoonBit personal runtime returned invalid ${label} fields`)
    }
    return { ...record, id: record.id, reason: record.reason, score: Number(record.score) } as T
  })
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

// ----------------------------------------------------
// 确定性文本指标：token 估算与命令安全判定
// MoonBit 负责纯计算；调用方在桥接不可用时回退到本地实现。
// ----------------------------------------------------

/** 尝试用 MoonBit 内核估算 token；桥接不可用时返回 null。 */
export function estimateTokensWithMoonBit(content: string): number | null {
  try {
    const value = getMoonBitBridge().estimateTokens(content)
    return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : null
  } catch {
    return null
  }
}

/** 尝试用 MoonBit 内核判定命令安全；返回 null 表示桥接不可用。 */
export function checkCommandSafetyWithMoonBit(command: string): string | null {
  try {
    const reason = getMoonBitBridge().checkCommandSafety(command)
    return typeof reason === 'string' ? reason : null
  } catch {
    return null
  }
}
