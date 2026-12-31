export const INBOX_PATROL_POLICY_MAX_PER_RUN = 10
export const INBOX_PATROL_POLICY_MAX_SOURCES = 20
export const INBOX_PATROL_POLICY_MAX_HISTORY = 20
export const INBOX_PATROL_EXPERIMENT_MAX_HISTORY = 10
export const INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES = 2
export const INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES = 4
export const INBOX_PATROL_EXPERIMENT_DEFAULT_MAX_DURATION_DAYS = 21
export const INBOX_PATROL_EXPERIMENT_MAX_DURATION_DAYS = 60
export const INBOX_PATROL_EXPERIMENT_MIN_DURATION_DAYS = 1

export const INBOX_PATROL_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const
export type InboxPatrolPriority = (typeof INBOX_PATROL_PRIORITIES)[number]
export const INBOX_PATROL_POLICY_ACTORS = [
  'manual',
  'recommendation',
  'personal_action',
  'rollback',
  'experiment',
] as const
export type InboxPatrolPolicyActor = (typeof INBOX_PATROL_POLICY_ACTORS)[number]

export interface InboxPatrolPolicy {
  version: number
  enabled: boolean
  minPriority: InboxPatrolPriority
  autoArchive: boolean
  autoTask: boolean
  archiveMinPriority: InboxPatrolPriority
  taskMinPriority: InboxPatrolPriority
  sourceMinPriority: Record<string, InboxPatrolPriority>
  maxPerRun: number
}

export const DEFAULT_INBOX_PATROL_POLICY: InboxPatrolPolicy = {
  version: 1,
  enabled: false,
  minPriority: 'high',
  autoArchive: true,
  autoTask: true,
  archiveMinPriority: 'high',
  taskMinPriority: 'high',
  sourceMinPriority: {},
  maxPerRun: 3,
}

export interface InboxPatrolThresholdRecommendation {
  minPriority: InboxPatrolPriority
  currentMinPriority: InboxPatrolPriority
  reasonCode: string
  confidence: number
}

export interface InboxPatrolSourceRecommendation extends InboxPatrolThresholdRecommendation {
  source: string
  applied: number
  waiting: number
}

export interface InboxPatrolSourceThreshold {
  source: string
  minPriority: InboxPatrolPriority
}

export interface InboxPatrolPolicyRecommendation {
  minPriority: InboxPatrolPriority
  reasonCode: string
  confidence: number
  currentMinPriority: InboxPatrolPriority
  autoArchive: boolean
  autoTask: boolean
  currentAutoArchive: boolean
  currentAutoTask: boolean
  archive: InboxPatrolThresholdRecommendation
  task: InboxPatrolThresholdRecommendation
  sources: InboxPatrolSourceRecommendation[]
  sourceMinPriority: InboxPatrolSourceThreshold[]
}

export interface InboxPatrolPolicyPatch {
  minPriority: InboxPatrolPriority
  autoArchive: boolean
  autoTask: boolean
  archiveMinPriority: InboxPatrolPriority
  taskMinPriority: InboxPatrolPriority
  sourceMinPriority: Record<string, InboxPatrolPriority>
}

export interface InboxPatrolPolicyChangeContext {
  actor?: InboxPatrolPolicyActor
  recommendationReasonCode?: string
  recommendationConfidence?: number
  rollbackFromVersion?: number
}

export interface InboxPatrolPolicyRevision {
  version: number
  capturedAt: string
  actor: InboxPatrolPolicyActor
  previous: InboxPatrolPolicy
  policy: InboxPatrolPolicy
  recommendationReasonCode?: string
  recommendationConfidence?: number
  rollbackFromVersion?: number
}

export type InboxPatrolPolicyVersionStatus =
  | 'insufficient_data'
  | 'stable'
  | 'improving'
  | 'regressed'

export interface InboxPatrolPolicyVersionMetrics {
  version: number
  runs: number
  scanned: number
  triaged: number
  autoApplied: number
  manualApplied: number
  waiting: number
  failed: number
  adoptionRate: number
}

export interface InboxPatrolPolicyVersionSignal {
  status: InboxPatrolPolicyVersionStatus
  reasonCode: string
  confidence: number
  currentVersion: number
  baselineVersion: number | null
  currentAdoptionRate: number
  baselineAdoptionRate: number | null
  currentQualityScore: number
  baselineQualityScore: number | null
  qualityDelta: number | null
  delta: number | null
  rollbackVersion: number | null
}

export interface InboxPatrolPolicyVersionEvaluation
  extends InboxPatrolPolicyVersionSignal {
  metrics: InboxPatrolPolicyVersionMetrics[]
}

export interface InboxPatrolPolicyVersionRunInput {
  policyVersion?: number
  scanned: number
  triaged: number
  pendingConfirm: unknown[]
  applyCandidates: unknown[]
  autoApplied?: {
    processed: number
    failed: number
  }
  appliedItems?: Array<{
    itemId: string
    mode: 'automatic' | 'manual'
    at: string
  }>
}

export const INBOX_PATROL_EXPERIMENT_ARMS = ['control', 'candidate'] as const
export type InboxPatrolPolicyExperimentArm = (typeof INBOX_PATROL_EXPERIMENT_ARMS)[number]

export const INBOX_PATROL_EXPERIMENT_STATUSES = [
  'running',
  'adopted',
  'discarded',
] as const
export type InboxPatrolPolicyExperimentStatus =
  (typeof INBOX_PATROL_EXPERIMENT_STATUSES)[number]

export const INBOX_PATROL_EXPERIMENT_DECISIONS = [
  'keep_running',
  'adopt',
  'discard',
] as const
export type InboxPatrolPolicyExperimentDecision =
  (typeof INBOX_PATROL_EXPERIMENT_DECISIONS)[number]

export const INBOX_PATROL_EXPERIMENT_SERIES_ACTIONS = [
  'continue',
  'switch',
  'promote',
  'stop',
] as const
export type InboxPatrolPolicyExperimentSeriesAction =
  (typeof INBOX_PATROL_EXPERIMENT_SERIES_ACTIONS)[number]

export interface InboxPatrolPolicyExperimentCandidate {
  id: string
  policy: InboxPatrolPolicy
  fingerprint: string
}

export interface InboxPatrolPolicyExperiment {
  id: string
  status: InboxPatrolPolicyExperimentStatus
  startedAt: string
  maxDurationDays: number
  controlVersion: number
  controlPolicy: InboxPatrolPolicy
  candidatePolicy: InboxPatrolPolicy
  candidateFingerprint: string
  candidates?: InboxPatrolPolicyExperimentCandidate[]
  explorationBudget?: InboxPatrolExplorationBudgetSummary
  decidedAt?: string
  decisionReasonCode?: string
  decisionConfidence?: number
  adoptedVersion?: number
  adoptedCandidateId?: string
}

export interface InboxPatrolExplorationBudgetSummary {
  percent: number
  status: string
  reasonCode: string
}

export interface InboxPatrolPolicyExperimentRunInput
  extends Omit<InboxPatrolPolicyVersionRunInput, 'policyVersion'> {
  experiment?: {
    id: string
    arm: InboxPatrolPolicyExperimentArm
    candidateId?: string
  }
}

export interface InboxPatrolPolicyExperimentArmMetrics {
  arm: InboxPatrolPolicyExperimentArm
  candidateId?: string
  runs: number
  scanned: number
  triaged: number
  autoApplied: number
  manualApplied: number
  waiting: number
  failed: number
  adoptionRate: number
}

export interface InboxPatrolPolicyExperimentCandidateMetrics
  extends InboxPatrolPolicyExperimentArmMetrics {
  candidateId: string
  qualityScore: number
  adoptionDelta: number
  qualityDelta: number
  banditScore: number
}

export interface InboxPatrolPolicyExperimentCandidateEvaluation {
  candidateId: string
  runs: number
  sample: number
  adoptionRate: number
  qualityScore: number
  adoptionDelta: number
  qualityDelta: number
  banditScore: number
  family: string
  historySource: string
  historyStatus: string
}

export interface InboxPatrolPolicyExperimentSignal {
  experimentId: string
  status: InboxPatrolPolicyVersionStatus
  decision: InboxPatrolPolicyExperimentDecision
  reasonCode: string
  confidence: number
  elapsedDays: number
  maxDurationDays: number
  remainingDays: number
  expired: boolean
  controlAdoptionRate: number
  candidateAdoptionRate: number
  controlQualityScore: number
  candidateQualityScore: number
  adoptionDelta: number
  qualityDelta: number
}

export interface InboxPatrolPolicyExperimentSelection
  extends InboxPatrolPolicyExperimentSignal {
  action: InboxPatrolPolicyExperimentSeriesAction
  earlyConverged: boolean
  explorationBudgetPercent: number
  currentCandidateId: string
  selectedCandidateId: string
  recommendedCandidateId: string
  selectedAdoptionRate: number
  selectedQualityScore: number
  selectedAdoptionDelta: number
  selectedQualityDelta: number
  recommendedAdoptionRate: number
  recommendedQualityScore: number
  recommendedAdoptionDelta: number
  recommendedQualityDelta: number
  exploredCandidates: number
  totalCandidates: number
  calibration: InboxPatrolPolicyBanditCalibration
  evaluations: InboxPatrolPolicyExperimentCandidateEvaluation[]
}

export interface InboxPatrolPolicyExperimentSeriesCandidate
  extends InboxPatrolPolicyExperimentCandidateMetrics {
  family: string
  historySource: string
  historyStatus: string
  selected: boolean
  recommended: boolean
}

export interface InboxPatrolPolicyExperimentSeriesDetail {
  action: InboxPatrolPolicyExperimentSeriesAction
  selectedCandidateId: string
  recommendedCandidateId: string
  currentCandidateId: string
  earlyConverged: boolean
  exploredCandidates: number
  totalCandidates: number
  controlQualityScore: number
  candidates: InboxPatrolPolicyExperimentSeriesCandidate[]
  calibration?: InboxPatrolPolicyBanditCalibration
  explorationBudget?: InboxPatrolExplorationBudgetSummary
}

export interface InboxPatrolPolicyExperimentEvaluation
  extends InboxPatrolPolicyExperimentSignal {
  controlMetrics: InboxPatrolPolicyExperimentArmMetrics
  candidateMetrics: InboxPatrolPolicyExperimentArmMetrics
  series?: InboxPatrolPolicyExperimentSeriesDetail
}

export interface InboxPatrolPolicyBanditCalibration {
  fingerprints: number
  knownFingerprints: number
  adopted: number
  rejected: number
  evidence: number
  priorQuality: number
  priorWeight: number
  status: string
  reasonCode: string
}

export interface InboxPatrolPolicyExperimentView {
  experiment: InboxPatrolPolicyExperiment
  evaluation: InboxPatrolPolicyExperimentEvaluation
}

function isInboxPatrolPriority(value: unknown): value is InboxPatrolPriority {
  return typeof value === 'string'
    && (INBOX_PATROL_PRIORITIES as readonly string[]).includes(value)
}

function normalizeSourceMinPriority(
  value: unknown
): Record<string, InboxPatrolPriority> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const normalized: Record<string, InboxPatrolPriority> = {}
  for (const [rawSource, rawPriority] of Object.entries(value as Record<string, unknown>)) {
    if (Object.keys(normalized).length >= INBOX_PATROL_POLICY_MAX_SOURCES) break
    const source = rawSource.trim().slice(0, 40)
    if (
      !source
      || source === '__proto__'
      || source === 'constructor'
      || source === 'prototype'
      || !isInboxPatrolPriority(rawPriority)
    ) continue
    normalized[source] = rawPriority
  }
  return Object.fromEntries(
    Object.entries(normalized).sort(([left], [right]) => left.localeCompare(right))
  )
}

export function normalizeInboxPatrolPolicy(value: unknown): InboxPatrolPolicy {
  const record = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
  const minPriority = isInboxPatrolPriority(record.minPriority)
    ? record.minPriority
    : DEFAULT_INBOX_PATROL_POLICY.minPriority
  const archiveMinPriority = isInboxPatrolPriority(record.archiveMinPriority)
    ? record.archiveMinPriority
    : minPriority
  const taskMinPriority = isInboxPatrolPriority(record.taskMinPriority)
    ? record.taskMinPriority
    : minPriority
  const rawMax = typeof record.maxPerRun === 'number' && Number.isFinite(record.maxPerRun)
    ? Math.round(record.maxPerRun)
    : DEFAULT_INBOX_PATROL_POLICY.maxPerRun
  return {
    version: typeof record.version === 'number' && Number.isFinite(record.version)
      ? Math.max(1, Math.floor(record.version))
      : DEFAULT_INBOX_PATROL_POLICY.version,
    enabled: record.enabled === true,
    minPriority,
    autoArchive: record.autoArchive !== false,
    autoTask: record.autoTask !== false,
    archiveMinPriority,
    taskMinPriority,
    sourceMinPriority: normalizeSourceMinPriority(record.sourceMinPriority),
    maxPerRun: Math.min(
      INBOX_PATROL_POLICY_MAX_PER_RUN,
      Math.max(1, rawMax)
    ),
  }
}

export function inboxPatrolRecommendationConfidence(
  recommendation: InboxPatrolPolicyRecommendation
): number {
  let confidence = 0
  if (
    recommendation.minPriority !== recommendation.currentMinPriority
    || recommendation.autoArchive !== recommendation.currentAutoArchive
    || recommendation.autoTask !== recommendation.currentAutoTask
  ) {
    confidence = Math.max(confidence, recommendation.confidence)
  }
  if (recommendation.archive.minPriority !== recommendation.archive.currentMinPriority) {
    confidence = Math.max(confidence, recommendation.archive.confidence)
  }
  if (recommendation.task.minPriority !== recommendation.task.currentMinPriority) {
    confidence = Math.max(confidence, recommendation.task.confidence)
  }
  for (const source of recommendation.sources) {
    if (source.minPriority !== source.currentMinPriority) {
      confidence = Math.max(confidence, source.confidence)
    }
  }
  return Math.min(100, Math.max(0, Math.round(confidence)))
}

export function buildInboxPatrolPolicyPatch(
  recommendation: InboxPatrolPolicyRecommendation
): InboxPatrolPolicyPatch {
  return {
    minPriority: recommendation.minPriority,
    autoArchive: recommendation.autoArchive,
    autoTask: recommendation.autoTask,
    archiveMinPriority: recommendation.archive.minPriority,
    taskMinPriority: recommendation.task.minPriority,
    sourceMinPriority: normalizeSourceMinPriority(
      Object.fromEntries(
        recommendation.sourceMinPriority.map((entry) => [entry.source, entry.minPriority])
      )
    ),
  }
}

export function summarizeInboxPatrolPolicyVersions(
  runs: InboxPatrolPolicyVersionRunInput[],
  currentVersion: number
): InboxPatrolPolicyVersionMetrics[] {
  const current = Number.isFinite(currentVersion)
    ? Math.max(1, Math.floor(currentVersion))
    : 1
  const byVersion = new Map<number, InboxPatrolPolicyVersionMetrics>()
  byVersion.set(current, {
    version: current,
    runs: 0,
    scanned: 0,
    triaged: 0,
    autoApplied: 0,
    manualApplied: 0,
    waiting: 0,
    failed: 0,
    adoptionRate: 0,
  })
  for (const run of runs) {
    const version = Number.isFinite(Number(run.policyVersion)) && Number(run.policyVersion) >= 1
      ? Math.floor(Number(run.policyVersion))
      : 1
    const metrics = byVersion.get(version) ?? {
      version,
      runs: 0,
      scanned: 0,
      triaged: 0,
      autoApplied: 0,
      manualApplied: 0,
      waiting: 0,
      failed: 0,
      adoptionRate: 0,
    }
    const manualKeys = new Set(
      (run.appliedItems ?? [])
        .filter((item) => item.mode === 'manual')
        .map((item) => `${item.itemId}:${item.at}`)
    )
    const waitingIds = new Set<string>()
    let anonymousWaiting = 0
    for (const item of [...run.pendingConfirm, ...run.applyCandidates]) {
      const itemId = item && typeof item === 'object' && 'itemId' in item
        ? (item as { itemId?: unknown }).itemId
        : null
      if (typeof itemId === 'string' && itemId) waitingIds.add(itemId)
      else anonymousWaiting += 1
    }
    metrics.runs += 1
    metrics.scanned += Math.max(0, Math.round(Number(run.scanned) || 0))
    metrics.triaged += Math.max(0, Math.round(Number(run.triaged) || 0))
    metrics.autoApplied += Math.max(0, Math.round(Number(run.autoApplied?.processed) || 0))
    metrics.failed += Math.max(0, Math.round(Number(run.autoApplied?.failed) || 0))
    metrics.manualApplied += manualKeys.size
    metrics.waiting += waitingIds.size + anonymousWaiting
    byVersion.set(version, metrics)
  }
  return Array.from(byVersion.values())
    .map((metrics) => {
      const attempted = metrics.autoApplied + metrics.waiting
      return {
        ...metrics,
        adoptionRate: attempted === 0
          ? 0
          : Math.round((metrics.autoApplied / attempted) * 100),
      }
    })
    .sort((left, right) => right.version - left.version)
}

export function buildInboxPatrolPolicyCandidate(
  current: InboxPatrolPolicy,
  patch: InboxPatrolPolicyPatch
): InboxPatrolPolicy {
  return normalizeInboxPatrolPolicy({
    ...current,
    ...patch,
    version: current.version,
  })
}

function experimentPolicySignature(policy: InboxPatrolPolicy): string {
  return JSON.stringify({
    minPriority: policy.minPriority,
    autoArchive: policy.autoArchive,
    autoTask: policy.autoTask,
    archiveMinPriority: policy.archiveMinPriority,
    taskMinPriority: policy.taskMinPriority,
    sourceMinPriority: normalizeSourceMinPriority(policy.sourceMinPriority),
  })
}

function readJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

export function inboxPatrolExperimentCandidateFingerprint(
  policy: InboxPatrolPolicy
): string {
  return experimentPolicySignature(policy)
}

export function inboxPatrolPoliciesDiffer(
  left: InboxPatrolPolicy,
  right: InboxPatrolPolicy
): boolean {
  return experimentPolicySignature(left) !== experimentPolicySignature(right)
}

export interface InboxPatrolBanditHistoryEntry {
  candidateId: string
  family: string
  fingerprint: string
  status: 'adopted' | 'discarded'
  adoptedVersion: number
  rejected: boolean
  sample: number
  qualityScore: number
}

export interface InboxPatrolBanditExperimentInput {
  status: string
  controlPolicy?: InboxPatrolPolicy
  candidates?: Array<{
    id: string
    policy: InboxPatrolPolicy
    fingerprint: string
  }>
  adoptedCandidateId?: string
  adoptedVersion?: number
}

export function inboxPatrolPolicyCandidateFamily(
  policy: InboxPatrolPolicy,
  current: InboxPatrolPolicy
): 'full' | 'global_only' | 'threshold_only' {
  if (
    policy.archiveMinPriority === policy.minPriority
    && policy.taskMinPriority === policy.minPriority
    && Object.keys(normalizeSourceMinPriority(policy.sourceMinPriority)).length === 0
  ) return 'global_only'
  if (
    policy.autoArchive !== current.autoArchive
    || policy.autoTask !== current.autoTask
  ) return 'full'
  return 'threshold_only'
}

export function buildInboxPatrolBanditHistory(
  experiments: Array<InboxPatrolBanditExperimentInput>,
  outcomes: Array<{ outcome: string }>
): InboxPatrolBanditHistoryEntry[] {
  const concluded = experiments.filter(
    (experiment) => experiment.status === 'adopted' || experiment.status === 'discarded'
  ).slice(0, 10)
  const outcomeByVersion = new Map<number, { processed: number; failed: number; waiting: number }>()
  for (const candidate of outcomes) {
    const parsed = readJsonObject(candidate.outcome)
    const adoptedVersion = Number(parsed.adoptedVersion)
    if (!Number.isFinite(adoptedVersion) || adoptedVersion < 1) continue
    const current = outcomeByVersion.get(adoptedVersion) ?? {
      processed: 0,
      failed: 0,
      waiting: 0,
    }
    current.processed += Math.max(0, Math.round(Number(parsed.processed) || 0))
    current.failed += Math.max(0, Math.round(Number(parsed.failed) || 0))
    current.waiting += Math.max(0, Math.round(Number(parsed.waiting) || 0))
    outcomeByVersion.set(adoptedVersion, current)
  }
  const history: InboxPatrolBanditHistoryEntry[] = []
  for (const experiment of concluded) {
    const status = experiment.status === 'adopted'
      ? 'adopted' as const
      : 'discarded' as const
    const adoptedVersion = Math.max(0, Math.floor(Number(experiment.adoptedVersion) || 0))
    const longTerm = outcomeByVersion.get(adoptedVersion)
    const attempted = longTerm
      ? longTerm.processed + longTerm.waiting
      : 0
    const qualityScore = attempted > 0 && longTerm
      ? Math.min(100, Math.max(0, Math.round(
          (longTerm.processed / attempted) * 100
          - Math.ceil((longTerm.failed * 100) / attempted) * 2
        )))
      : 0
    for (const candidate of experiment.candidates ?? []) {
      const isAdopted = status === 'adopted' && candidate.id === experiment.adoptedCandidateId
      if (status === 'discarded' || isAdopted) {
        history.push({
          candidateId: candidate.id,
          family: inboxPatrolPolicyCandidateFamily(
            candidate.policy,
            experiment.controlPolicy ?? candidate.policy
          ),
          fingerprint: candidate.fingerprint,
          status,
          adoptedVersion,
          rejected: status === 'discarded',
          sample: attempted,
          qualityScore,
        })
      }
    }
  }
  return history
}

export function buildInboxPatrolCandidateContexts(
  experiment: InboxPatrolPolicyExperiment
): Array<{
  candidateId: string
  family: string
  fingerprint: string
}> {
  return (experiment.candidates ?? []).map(candidate => ({
    candidateId: candidate.id,
    family: inboxPatrolPolicyCandidateFamily(
      candidate.policy,
      experiment.controlPolicy
    ),
    fingerprint: candidate.fingerprint,
  }))
}

export function assignInboxPatrolExperimentArm(
  experimentId: string,
  dateKey: string
): InboxPatrolPolicyExperimentArm {
  const seed = `${experimentId}:${dateKey}`
  let hash = 0x811c9dc5
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return ((hash >>> 0) & 1) === 0 ? 'control' : 'candidate'
}

export function normalizeInboxPatrolExperimentMaxDurationDays(value: unknown): number {
  if (value === undefined || value === null || value === '') {
    return INBOX_PATROL_EXPERIMENT_DEFAULT_MAX_DURATION_DAYS
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return INBOX_PATROL_EXPERIMENT_DEFAULT_MAX_DURATION_DAYS
  return Math.min(
    INBOX_PATROL_EXPERIMENT_MAX_DURATION_DAYS,
    Math.max(INBOX_PATROL_EXPERIMENT_MIN_DURATION_DAYS, Math.round(parsed))
  )
}

export function inboxPatrolExperimentElapsedDays(startedAt: string, now: Date): number {
  const startMs = new Date(startedAt).getTime()
  const nowMs = now.getTime()
  if (!Number.isFinite(startMs) || !Number.isFinite(nowMs) || nowMs <= startMs) return 0
  return Math.floor((nowMs - startMs) / 86_400_000)
}

export function inboxPatrolExperimentTimeState(
  experiment: Pick<InboxPatrolPolicyExperiment, 'startedAt' | 'maxDurationDays'>,
  now: Date
): {
  elapsedDays: number
  maxDurationDays: number
  remainingDays: number
  expired: boolean
} {
  const maxDurationDays = normalizeInboxPatrolExperimentMaxDurationDays(experiment.maxDurationDays)
  const elapsedDays = inboxPatrolExperimentElapsedDays(experiment.startedAt, now)
  const expired = elapsedDays >= maxDurationDays
  return {
    elapsedDays,
    maxDurationDays,
    remainingDays: expired ? 0 : maxDurationDays - elapsedDays,
    expired,
  }
}

function emptyExperimentArmMetrics(
  arm: InboxPatrolPolicyExperimentArm
): InboxPatrolPolicyExperimentArmMetrics {
  return {
    arm,
    runs: 0,
    scanned: 0,
    triaged: 0,
    autoApplied: 0,
    manualApplied: 0,
    waiting: 0,
    failed: 0,
    adoptionRate: 0,
  }
}

function accumulateExperimentRun(
  metrics: InboxPatrolPolicyExperimentArmMetrics,
  run: InboxPatrolPolicyExperimentRunInput
): void {
  const manualKeys = new Set(
    (run.appliedItems ?? [])
      .filter((item) => item.mode === 'manual')
      .map((item) => `${item.itemId}:${item.at}`)
  )
  const waitingIds = new Set<string>()
  let anonymousWaiting = 0
  for (const item of [...run.pendingConfirm, ...run.applyCandidates]) {
    const itemId = item && typeof item === 'object' && 'itemId' in item
      ? (item as { itemId?: unknown }).itemId
      : null
    if (typeof itemId === 'string' && itemId) waitingIds.add(itemId)
    else anonymousWaiting += 1
  }
  metrics.runs += 1
  metrics.scanned += Math.max(0, Math.round(Number(run.scanned) || 0))
  metrics.triaged += Math.max(0, Math.round(Number(run.triaged) || 0))
  metrics.autoApplied += Math.max(0, Math.round(Number(run.autoApplied?.processed) || 0))
  metrics.failed += Math.max(0, Math.round(Number(run.autoApplied?.failed) || 0))
  metrics.manualApplied += manualKeys.size
  metrics.waiting += waitingIds.size + anonymousWaiting
}

function finalizeExperimentArmMetrics(
  metrics: InboxPatrolPolicyExperimentArmMetrics
): InboxPatrolPolicyExperimentArmMetrics {
  const attempted = metrics.autoApplied + metrics.waiting
  return {
    ...metrics,
    adoptionRate: attempted === 0
      ? 0
      : Math.round((metrics.autoApplied / attempted) * 100),
  }
}

export function summarizeInboxPatrolPolicyExperiment(
  experimentId: string,
  runs: InboxPatrolPolicyExperimentRunInput[]
): InboxPatrolPolicyExperimentArmMetrics[] {
  const byArm = new Map<InboxPatrolPolicyExperimentArm, InboxPatrolPolicyExperimentArmMetrics>([
    ['control', emptyExperimentArmMetrics('control')],
    ['candidate', emptyExperimentArmMetrics('candidate')],
  ])
  for (const run of runs) {
    if (!experimentId || run.experiment?.id !== experimentId) continue
    const metrics = byArm.get(run.experiment.arm)
    if (!metrics) continue
    accumulateExperimentRun(metrics, run)
  }
  return INBOX_PATROL_EXPERIMENT_ARMS.map((arm) => (
    finalizeExperimentArmMetrics(
      byArm.get(arm) as InboxPatrolPolicyExperimentArmMetrics
    )
  ))
}

export function inboxPatrolArmQualityScore(
  metrics: Pick<
    InboxPatrolPolicyExperimentArmMetrics,
    'autoApplied' | 'manualApplied' | 'waiting' | 'failed'
  >
): number {
  const attempted = metrics.autoApplied + metrics.waiting
  if (attempted <= 0) return 0
  const failurePenalty = Math.ceil((metrics.failed * 100) / attempted)
  const manualPenalty = Math.ceil((metrics.manualApplied * 100) / attempted)
  const score = Math.round((metrics.autoApplied / attempted) * 100)
    - failurePenalty * 2
    - manualPenalty
  return Math.min(100, Math.max(0, score))
}

export function inboxPatrolExperimentBanditScore(
  candidate: Pick<
    InboxPatrolPolicyExperimentArmMetrics,
    'runs' | 'autoApplied' | 'manualApplied' | 'waiting' | 'failed' | 'adoptionRate'
  >,
  control: Pick<
    InboxPatrolPolicyExperimentArmMetrics,
    'runs' | 'autoApplied' | 'manualApplied' | 'waiting' | 'failed' | 'adoptionRate'
  >
): number {
  const sample = candidate.autoApplied + candidate.waiting
  const qualityDelta = inboxPatrolArmQualityScore(candidate)
    - inboxPatrolArmQualityScore(control)
  const adoptionDelta = candidate.adoptionRate - control.adoptionRate
  const evidence = candidate.runs + sample
  return qualityDelta * 100 + adoptionDelta * 25 + Math.trunc(4000 / (evidence + 2))
}

export interface InboxPatrolPolicyExperimentSeriesSummary {
  control: InboxPatrolPolicyExperimentArmMetrics
  controlQualityScore: number
  candidates: InboxPatrolPolicyExperimentCandidateMetrics[]
  currentCandidateId: string
}

export function summarizeInboxPatrolPolicyExperimentSeries(
  experiment: InboxPatrolPolicyExperiment,
  runs: InboxPatrolPolicyExperimentRunInput[]
): InboxPatrolPolicyExperimentSeriesSummary {
  const configuredCandidates = experiment.candidates?.length
    ? experiment.candidates
    : [{
        id: 'candidate-1',
        policy: experiment.candidatePolicy,
        fingerprint: experiment.candidateFingerprint,
      }]
  const control = emptyExperimentArmMetrics('control')
  const candidateMetrics = new Map<string, InboxPatrolPolicyExperimentArmMetrics>()
  for (const candidate of configuredCandidates) {
    candidateMetrics.set(
      candidate.id,
      emptyExperimentArmMetrics('candidate')
    )
  }
  let currentCandidateId = ''
  for (const run of runs) {
    if (!experiment.id || run.experiment?.id !== experiment.id) continue
    if (run.experiment.arm === 'control') {
      accumulateExperimentRun(control, run)
      continue
    }
    if (run.experiment.arm !== 'candidate') continue
    const candidateId = run.experiment.candidateId
      ? (candidateMetrics.has(run.experiment.candidateId)
        ? run.experiment.candidateId
        : null)
      : configuredCandidates[0].id
    if (!candidateId) continue
    const metrics = candidateMetrics.get(candidateId)
    if (!metrics) continue
    if (!currentCandidateId) currentCandidateId = candidateId
    accumulateExperimentRun(metrics, run)
  }
  const finalizedControl = finalizeExperimentArmMetrics(control)
  const controlQualityScore = inboxPatrolArmQualityScore(finalizedControl)
  const candidates = configuredCandidates.map((candidate): InboxPatrolPolicyExperimentCandidateMetrics => {
    const metrics = finalizeExperimentArmMetrics(
      candidateMetrics.get(candidate.id) as InboxPatrolPolicyExperimentArmMetrics
    )
    const qualityScore = inboxPatrolArmQualityScore(metrics)
    return {
      ...metrics,
      arm: 'candidate',
      candidateId: candidate.id,
      qualityScore,
      adoptionDelta: metrics.adoptionRate - finalizedControl.adoptionRate,
      qualityDelta: qualityScore - controlQualityScore,
      banditScore: inboxPatrolExperimentBanditScore(metrics, finalizedControl),
    }
  })
  return {
    control: finalizedControl,
    controlQualityScore,
    candidates,
    currentCandidateId,
  }
}

export function buildInboxPatrolExperimentCandidatePatches(
  current: InboxPatrolPolicy,
  recommended: InboxPatrolPolicyPatch
): InboxPatrolPolicyPatch[] {
  const normalizedCurrent = normalizeInboxPatrolPolicy(current)
  const full = normalizeInboxPatrolPolicy({
    ...normalizedCurrent,
    ...recommended,
    version: normalizedCurrent.version,
  })
  const thresholdOnly = normalizeInboxPatrolPolicy({
    ...normalizedCurrent,
    ...recommended,
    autoArchive: normalizedCurrent.autoArchive,
    autoTask: normalizedCurrent.autoTask,
    version: normalizedCurrent.version,
  })
  const globalOnly = normalizeInboxPatrolPolicy({
    ...normalizedCurrent,
    ...recommended,
    archiveMinPriority: recommended.minPriority,
    taskMinPriority: recommended.minPriority,
    sourceMinPriority: {},
    version: normalizedCurrent.version,
  })
  const seen = new Set([inboxPatrolExperimentCandidateFingerprint(normalizedCurrent)])
  const patches: InboxPatrolPolicyPatch[] = []
  for (const policy of [full, thresholdOnly, globalOnly]) {
    const fingerprint = inboxPatrolExperimentCandidateFingerprint(policy)
    if (seen.has(fingerprint)) continue
    seen.add(fingerprint)
    patches.push({
      minPriority: policy.minPriority,
      autoArchive: policy.autoArchive,
      autoTask: policy.autoTask,
      archiveMinPriority: policy.archiveMinPriority,
      taskMinPriority: policy.taskMinPriority,
      sourceMinPriority: normalizeSourceMinPriority(policy.sourceMinPriority),
    })
  }
  return patches.slice(0, INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES)
}
