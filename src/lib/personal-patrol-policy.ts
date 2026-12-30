export const INBOX_PATROL_POLICY_MAX_PER_RUN = 10
export const INBOX_PATROL_POLICY_MAX_SOURCES = 20
export const INBOX_PATROL_POLICY_MAX_HISTORY = 20

export const INBOX_PATROL_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const
export type InboxPatrolPriority = (typeof INBOX_PATROL_PRIORITIES)[number]
export const INBOX_PATROL_POLICY_ACTORS = [
  'manual',
  'recommendation',
  'personal_action',
  'rollback',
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
