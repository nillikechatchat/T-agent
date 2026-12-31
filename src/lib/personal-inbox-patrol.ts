import { randomUUID } from 'node:crypto'
import {
  selectPatrolPolicyExperimentCandidateWithMoonBit,
  selectPatrolAutoApplyWithMoonBit,
  selectPatrolPendingWithMoonBit,
  selectPatrolTriageIdsWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'
import { db } from '@/lib/db'
import {
  DEFAULT_INBOX_PATROL_POLICY,
  INBOX_PATROL_EXPERIMENT_ARMS,
  INBOX_PATROL_EXPERIMENT_MAX_HISTORY,
  INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES,
  INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES,
  INBOX_PATROL_EXPERIMENT_STATUSES,
  INBOX_PATROL_POLICY_MAX_PER_RUN,
  INBOX_PATROL_POLICY_MAX_HISTORY,
  INBOX_PATROL_POLICY_ACTORS,
  assignInboxPatrolExperimentArm,
  buildInboxPatrolBanditHistory,
  buildInboxPatrolCandidateContexts,
  inboxPatrolExperimentCandidateFingerprint,
  inboxPatrolExperimentTimeState,
  inboxPatrolPoliciesDiffer,
  normalizeInboxPatrolPolicy,
  normalizeInboxPatrolExperimentMaxDurationDays,
  summarizeInboxPatrolPolicyExperimentSeries,
  type InboxPatrolPolicyExperimentCandidate,
  type InboxPatrolPolicyExperiment,
  type InboxPatrolPolicyExperimentArm,
  type InboxPatrolPolicyExperimentEvaluation,
  type InboxPatrolPolicyExperimentStatus,
  type InboxPatrolPolicyActor,
  type InboxPatrolPolicyChangeContext,
  type InboxPatrolExplorationBudgetSummary,
  type InboxPatrolPolicy,
  type InboxPatrolPolicyRevision,
} from '@/lib/personal-patrol-policy'
import {
  applyInboxTriageBatch,
  triageInboxItem,
  type ApplyInboxTriageResult,
  type InboxPriority,
  type InboxTriage,
  type InboxTriageAction,
} from '@/lib/personal-inbox'
import { recordPersonalOutcome } from '@/lib/personal-flywheel'
import { dispatchPersonalPush, resolveAgentPushOwner } from '@/lib/personal-push'
import {
  resolvePersonalExplorationBudget,
  summarizeExplorationBudget,
} from '@/lib/personal-exploration-budget'

export const PERSONAL_INBOX_PATROL_PREF_KEY = 'personal.inboxPatrol'
export const INBOX_PATROL_HOUR = 8
export const INBOX_PATROL_MAX_TRIAGE = 3
export const INBOX_PATROL_MAX_PENDING = 5
export const INBOX_PATROL_MAX_AGENTS = 20
export const INBOX_PATROL_MAX_HISTORY = 10
const STALE_TOLERANCE_MS = 10_000

const PATROL_ACTIONS: readonly InboxTriageAction[] = ['reply', 'task', 'schedule', 'archive', 'merge']
const PATROL_PRIORITIES: readonly InboxPriority[] = ['low', 'medium', 'high', 'urgent']

export {
  DEFAULT_INBOX_PATROL_POLICY,
  INBOX_PATROL_EXPERIMENT_MAX_HISTORY,
  INBOX_PATROL_POLICY_MAX_PER_RUN,
  INBOX_PATROL_POLICY_MAX_HISTORY,
  INBOX_PATROL_POLICY_ACTORS,
  normalizeInboxPatrolPolicy,
  type InboxPatrolPolicy,
  type InboxPatrolPolicyActor,
  type InboxPatrolPolicyChangeContext,
  type InboxPatrolPolicyExperiment,
  type InboxPatrolPolicyRevision,
}

export interface InboxPatrolAutoApplySummary {
  processed: number
  archived: number
  tasksCreated: number
  skipped: number
  failed: number
  policyVersion?: number
  byAction?: { archive: number; task: number }
  bySource?: Record<string, number>
}

export interface InboxPatrolItem {
  itemId: string
  title: string
  priority: InboxPriority
  actionType: InboxTriageAction
  summary: string
  reason: string
  source: string
  duplicateOf: string
  linkedGoalId: string
  hasReplyDraft: boolean
}

export type InboxPatrolActionCounts = Record<InboxTriageAction, number>

export interface InboxPatrolDigest {
  agentId: string
  dateKey: string
  ranAt: string
  scanned: number
  triaged: number
  failed: number
  remainingUntriaged: number
  pendingConfirm: InboxPatrolItem[]
  applyCandidates: InboxPatrolItem[]
  counts: InboxPatrolActionCounts
  pushed: boolean
  policyVersion?: number
  explorationBudget?: InboxPatrolExplorationBudgetSummary
  policyExperiment?: {
    id: string
    arm: InboxPatrolPolicyExperimentArm
    controlVersion: number
    candidateId?: string
  }
  autoApplied?: InboxPatrolAutoApplySummary
  appliedItems?: Array<{
    itemId: string
    action: 'archived' | 'snoozed' | 'task_created'
    mode: 'automatic' | 'manual'
    at: string
    error?: string
  }>
}

export interface InboxPatrolSweepResult {
  agents: number
  ran: number
  triaged: number
  pushed: number
  deliveryPending: number
}

interface InboxPatrolState {
  agents: Record<string, InboxPatrolDigest>
  history: Record<string, InboxPatrolDigest[]>
  policies: Record<string, InboxPatrolPolicy>
  policyHistory: Record<string, InboxPatrolPolicyRevision[]>
  experiments: Record<string, InboxPatrolPolicyExperiment[]>
}

export type InboxPatrolExperimentStartResult =
  | { ok: true; experiment: InboxPatrolPolicyExperiment }
  | {
      ok: false
      reason:
        | 'owner_unavailable'
        | 'policy_disabled'
        | 'candidate_unchanged'
        | 'experiment_already_running'
    }

export type InboxPatrolExperimentSeriesStartResult =
  | { ok: true; experiment: InboxPatrolPolicyExperiment }
  | {
      ok: false
      reason:
        | 'owner_unavailable'
        | 'policy_disabled'
        | 'candidate_unchanged'
        | 'candidate_duplicate'
        | 'candidate_count_invalid'
        | 'experiment_already_running'
    }

export type InboxPatrolExperimentDecisionResult =
  | {
      ok: true
      experiment: InboxPatrolPolicyExperiment
      policy?: InboxPatrolPolicy
    }
  | {
      ok: false
      reason:
        | 'owner_unavailable'
        | 'experiment_not_found'
        | 'experiment_not_running'
        | 'candidate_not_found'
    }

interface InboxPatrolExperimentDecisionContext {
  reasonCode?: string
  confidence?: number
  candidateId?: string
  now?: Date
  evaluation?: InboxPatrolPolicyExperimentEvaluation
}

interface PatrolInboxRow {
  id: string
  title: string
  source: string
  priority: string
  summary: string
  dueAt: Date | null
  metadata: string
  updatedAt: Date
}

interface ParsedTriage {
  summary: string
  priority: InboxPriority
  actionType: InboxTriageAction
  linkedGoalId: string
  duplicateOf: string
  replyDraft: string
  reasons: string[]
  generatedAt: string
}

function emptyState(): InboxPatrolState {
  return {
    agents: {},
    history: {},
    policies: {},
    policyHistory: {},
    experiments: {},
  }
}

function emptyCounts(): InboxPatrolActionCounts {
  return { reply: 0, task: 0, schedule: 0, archive: 0, merge: 0 }
}

function padClock(value: number): string {
  return String(value).padStart(2, '0')
}

export function inboxPatrolDateKey(now: Date): string {
  return `${now.getFullYear()}-${padClock(now.getMonth() + 1)}-${padClock(now.getDate())}`
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function readMetadata(raw: string | null | undefined): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : {}
  } catch {
    return {}
  }
}

function parseTriage(raw: unknown, fallbackPriority: InboxPriority): ParsedTriage | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  const actionType = typeof record.actionType === 'string'
    && (PATROL_ACTIONS as readonly string[]).includes(record.actionType)
    ? record.actionType as InboxTriageAction
    : null
  if (!actionType) return null
  const priority = typeof record.priority === 'string'
    && (PATROL_PRIORITIES as readonly string[]).includes(record.priority)
    ? record.priority as InboxPriority
    : fallbackPriority
  const reasons = Array.isArray(record.reasons)
    ? (record.reasons as unknown[])
        .filter((reason): reason is string => typeof reason === 'string' && Boolean(reason.trim()))
        .slice(0, 4)
        .map((reason) => reason.trim().slice(0, 160))
    : []
  return {
    summary: typeof record.summary === 'string' ? record.summary.slice(0, 600) : '',
    priority,
    actionType,
    linkedGoalId: typeof record.linkedGoalId === 'string' ? record.linkedGoalId.slice(0, 100) : '',
    duplicateOf: typeof record.duplicateOf === 'string' ? record.duplicateOf.slice(0, 100) : '',
    replyDraft: typeof record.replyDraft === 'string' ? record.replyDraft.slice(0, 1200) : '',
    reasons,
    generatedAt: typeof record.generatedAt === 'string' ? record.generatedAt : '',
  }
}

function normalizePriority(value: unknown): InboxPriority {
  return typeof value === 'string' && (PATROL_PRIORITIES as readonly string[]).includes(value)
    ? value as InboxPriority
    : 'medium'
}

function normalizeAction(value: unknown): InboxTriageAction {
  return typeof value === 'string' && (PATROL_ACTIONS as readonly string[]).includes(value)
    ? value as InboxTriageAction
    : 'task'
}

function parsePolicyActor(value: unknown): InboxPatrolPolicyActor {
  return typeof value === 'string'
    && (INBOX_PATROL_POLICY_ACTORS as readonly string[]).includes(value)
    ? value as InboxPatrolPolicyActor
    : 'manual'
}

function parsePolicyRevision(value: unknown): InboxPatrolPolicyRevision | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const version = Number(record.version)
  if (
    typeof record.capturedAt !== 'string'
    || !Number.isFinite(version)
    || version < 1
    || !record.previous
    || !record.policy
  ) return null
  return {
    version: Math.floor(version),
    capturedAt: record.capturedAt,
    actor: parsePolicyActor(record.actor),
    previous: normalizeInboxPatrolPolicy(record.previous),
    policy: normalizeInboxPatrolPolicy(record.policy),
    ...(typeof record.recommendationReasonCode === 'string'
      ? { recommendationReasonCode: record.recommendationReasonCode.slice(0, 80) }
      : {}),
    ...(Number.isFinite(Number(record.recommendationConfidence))
      ? {
          recommendationConfidence: Math.min(100, Math.max(
            0,
            Math.round(Number(record.recommendationConfidence))
          )),
        }
      : {}),
    ...(Number.isFinite(Number(record.rollbackFromVersion)) && Number(record.rollbackFromVersion) >= 1
      ? { rollbackFromVersion: Math.floor(Number(record.rollbackFromVersion)) }
      : {}),
  }
}

function parseExperimentArm(value: unknown): InboxPatrolPolicyExperimentArm | null {
  return typeof value === 'string'
    && (INBOX_PATROL_EXPERIMENT_ARMS as readonly string[]).includes(value)
    ? value as InboxPatrolPolicyExperimentArm
    : null
}

function parseExperimentStatus(value: unknown): InboxPatrolPolicyExperimentStatus | null {
  return typeof value === 'string'
    && (INBOX_PATROL_EXPERIMENT_STATUSES as readonly string[]).includes(value)
    ? value as InboxPatrolPolicyExperimentStatus
    : null
}

function parseExperimentCandidates(
  value: unknown,
  canonicalPolicy: InboxPatrolPolicy
): InboxPatrolPolicyExperimentCandidate[] | undefined {
  if (!Array.isArray(value)) return undefined
  const candidates: InboxPatrolPolicyExperimentCandidate[] = []
  const seenIds = new Set<string>()
  const seenFingerprints = new Set<string>()
  for (const entry of value) {
    if (candidates.length >= INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES) break
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const id = typeof record.id === 'string' ? record.id.trim().slice(0, 40) : ''
    if (
      !id
      || id === '__proto__'
      || id === 'constructor'
      || id === 'prototype'
      || seenIds.has(id)
    ) continue
    const policy = normalizeInboxPatrolPolicy(record.policy)
    const fingerprint = inboxPatrolExperimentCandidateFingerprint(policy)
    if (seenFingerprints.has(fingerprint)) continue
    seenIds.add(id)
    seenFingerprints.add(fingerprint)
    candidates.push({ id, policy, fingerprint })
  }
  if (candidates.length < INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES) return undefined
  const canonicalFingerprint = inboxPatrolExperimentCandidateFingerprint(canonicalPolicy)
  const normalized: InboxPatrolPolicyExperimentCandidate[] = [{
    id: candidates[0].id,
    policy: canonicalPolicy,
    fingerprint: canonicalFingerprint,
  }]
  const finalIds = new Set([candidates[0].id])
  const finalFingerprints = new Set([canonicalFingerprint])
  for (const candidate of candidates.slice(1)) {
    if (finalIds.has(candidate.id) || finalFingerprints.has(candidate.fingerprint)) continue
    finalIds.add(candidate.id)
    finalFingerprints.add(candidate.fingerprint)
    normalized.push(candidate)
    if (normalized.length >= INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES) break
  }
  return normalized.length >= INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES
    ? normalized
    : undefined
}

function parseExplorationBudget(
  value: unknown
): InboxPatrolExplorationBudgetSummary | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const percent = Number(record.percent)
  if (
    !Number.isFinite(percent)
    || percent < 50
    || percent > 150
    || typeof record.status !== 'string'
    || typeof record.reasonCode !== 'string'
  ) return undefined
  return {
    percent: Math.round(percent),
    status: record.status.slice(0, 20),
    reasonCode: record.reasonCode.slice(0, 60),
  }
}

function parsePolicyExperiment(value: unknown): InboxPatrolPolicyExperiment | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const status = parseExperimentStatus(record.status)
  const controlVersion = Number(record.controlVersion)
  if (
    typeof record.id !== 'string'
    || !record.id
    || !status
    || typeof record.startedAt !== 'string'
    || !Number.isFinite(controlVersion)
    || controlVersion < 1
    || !record.controlPolicy
    || !record.candidatePolicy
  ) return null
  const controlPolicy = normalizeInboxPatrolPolicy(record.controlPolicy)
  const candidatePolicy = normalizeInboxPatrolPolicy(record.candidatePolicy)
  const candidates = parseExperimentCandidates(record.candidates, candidatePolicy)
  const adoptedCandidateIdRaw = typeof record.adoptedCandidateId === 'string'
    ? record.adoptedCandidateId.trim()
    : ''
  const adoptedCandidateId = adoptedCandidateIdRaw
    && candidates?.some((candidate) => candidate.id === adoptedCandidateIdRaw)
    ? adoptedCandidateIdRaw
    : undefined
  const explorationBudget = parseExplorationBudget(record.explorationBudget)
  return {
    id: record.id.slice(0, 80),
    status,
    startedAt: record.startedAt,
    maxDurationDays: normalizeInboxPatrolExperimentMaxDurationDays(record.maxDurationDays),
    controlVersion: Math.floor(controlVersion),
    controlPolicy,
    candidatePolicy,
    candidateFingerprint: typeof record.candidateFingerprint === 'string'
      ? record.candidateFingerprint.slice(0, 1000)
      : inboxPatrolExperimentCandidateFingerprint(candidatePolicy),
    ...(candidates ? { candidates } : {}),
    ...(explorationBudget ? { explorationBudget } : {}),
    ...(typeof record.decidedAt === 'string' ? { decidedAt: record.decidedAt } : {}),
    ...(typeof record.decisionReasonCode === 'string'
      ? { decisionReasonCode: record.decisionReasonCode.slice(0, 80) }
      : {}),
    ...(Number.isFinite(Number(record.decisionConfidence))
      ? {
          decisionConfidence: Math.min(100, Math.max(
            0,
            Math.round(Number(record.decisionConfidence))
          )),
        }
      : {}),
    ...(Number.isFinite(Number(record.adoptedVersion)) && Number(record.adoptedVersion) >= 1
      ? { adoptedVersion: Math.floor(Number(record.adoptedVersion)) }
      : {}),
    ...(adoptedCandidateId ? { adoptedCandidateId } : {}),
  }
}

function parseAutoApplied(value: unknown): InboxPatrolAutoApplySummary | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const count = (key: string) => (
    Number.isFinite(Number(record[key])) ? Math.max(0, Number(record[key])) : 0
  )
  const byAction = record.byAction && typeof record.byAction === 'object' && !Array.isArray(record.byAction)
    ? {
        archive: Number.isFinite(Number((record.byAction as Record<string, unknown>).archive))
          ? Math.max(0, Number((record.byAction as Record<string, unknown>).archive))
          : 0,
        task: Number.isFinite(Number((record.byAction as Record<string, unknown>).task))
          ? Math.max(0, Number((record.byAction as Record<string, unknown>).task))
          : 0,
      }
    : undefined
  const bySource = record.bySource && typeof record.bySource === 'object' && !Array.isArray(record.bySource)
    ? Object.fromEntries(
        Object.entries(record.bySource as Record<string, unknown>)
          .filter(([source, count]) => Boolean(source) && Number.isFinite(Number(count)))
          .slice(0, 20)
          .map(([source, count]) => [source.slice(0, 40), Math.max(0, Number(count))])
      )
    : undefined
  return {
    processed: count('processed'),
    archived: count('archived'),
    tasksCreated: count('tasksCreated'),
    skipped: count('skipped'),
    failed: count('failed'),
    ...(Number.isFinite(Number(record.policyVersion)) && Number(record.policyVersion) >= 1
      ? { policyVersion: Math.floor(Number(record.policyVersion)) }
      : {}),
    ...(byAction ? { byAction } : {}),
    ...(bySource ? { bySource } : {}),
  }
}

function parseDigest(agentId: string, value: unknown): InboxPatrolDigest | null {
  if (!agentId || !value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.dateKey !== 'string' || typeof record.ranAt !== 'string') return null
  const autoApplied = parseAutoApplied(record.autoApplied)
  const explorationBudget = parseExplorationBudget(record.explorationBudget)
  return {
    agentId,
    dateKey: record.dateKey,
    ranAt: record.ranAt,
    scanned: Number.isFinite(Number(record.scanned)) ? Number(record.scanned) : 0,
    triaged: Number.isFinite(Number(record.triaged)) ? Number(record.triaged) : 0,
    failed: Number.isFinite(Number(record.failed)) ? Number(record.failed) : 0,
    remainingUntriaged: Number.isFinite(Number(record.remainingUntriaged))
      ? Number(record.remainingUntriaged)
      : 0,
    pendingConfirm: Array.isArray(record.pendingConfirm)
      ? (record.pendingConfirm as unknown[])
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
          .map((item) => ({
            itemId: typeof item.itemId === 'string' ? item.itemId : '',
            title: typeof item.title === 'string' ? item.title.slice(0, 200) : '',
            priority: normalizePriority(item.priority),
            actionType: normalizeAction(item.actionType),
            summary: typeof item.summary === 'string' ? item.summary.slice(0, 600) : '',
            reason: typeof item.reason === 'string' ? item.reason.slice(0, 120) : '',
            source: typeof item.source === 'string' ? item.source.slice(0, 40) : '',
            duplicateOf: typeof item.duplicateOf === 'string' ? item.duplicateOf.slice(0, 100) : '',
            linkedGoalId: typeof item.linkedGoalId === 'string' ? item.linkedGoalId.slice(0, 100) : '',
            hasReplyDraft: item.hasReplyDraft === true,
          }))
          .filter((item) => Boolean(item.itemId))
          .slice(0, 10)
      : [],
    applyCandidates: Array.isArray(record.applyCandidates)
      ? (record.applyCandidates as unknown[])
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
          .map((item) => ({
            itemId: typeof item.itemId === 'string' ? item.itemId : '',
            title: typeof item.title === 'string' ? item.title.slice(0, 200) : '',
            priority: normalizePriority(item.priority),
            actionType: normalizeAction(item.actionType),
            summary: typeof item.summary === 'string' ? item.summary.slice(0, 600) : '',
            reason: typeof item.reason === 'string' ? item.reason.slice(0, 120) : '',
            source: typeof item.source === 'string' ? item.source.slice(0, 40) : '',
            duplicateOf: typeof item.duplicateOf === 'string' ? item.duplicateOf.slice(0, 100) : '',
            linkedGoalId: typeof item.linkedGoalId === 'string' ? item.linkedGoalId.slice(0, 100) : '',
            hasReplyDraft: item.hasReplyDraft === true,
          }))
          .filter((item) => Boolean(item.itemId))
          .slice(0, 10)
      : [],
    counts: {
      ...emptyCounts(),
      ...(record.counts && typeof record.counts === 'object'
        ? Object.fromEntries(
            PATROL_ACTIONS.map((action) => {
              const value = (record.counts as Record<string, unknown>)[action]
              return [action, Number.isFinite(Number(value)) ? Math.max(0, Number(value)) : 0]
            })
          )
        : {}),
    },
    pushed: record.pushed === true,
    ...(explorationBudget ? { explorationBudget } : {}),
    ...(Number.isFinite(Number(record.policyVersion)) && Number(record.policyVersion) >= 1
      ? { policyVersion: Math.floor(Number(record.policyVersion)) }
      : {}),
    ...(record.policyExperiment && typeof record.policyExperiment === 'object'
      && !Array.isArray(record.policyExperiment)
      ? (() => {
          const experiment = record.policyExperiment as Record<string, unknown>
          const arm = parseExperimentArm(experiment.arm)
          const controlVersion = Number(experiment.controlVersion)
          if (
            typeof experiment.id !== 'string'
            || !experiment.id
            || !arm
            || !Number.isFinite(controlVersion)
            || controlVersion < 1
          ) return {}
          const candidateId = typeof experiment.candidateId === 'string'
            ? experiment.candidateId.trim().slice(0, 40)
            : ''
          return {
            policyExperiment: {
              id: experiment.id.slice(0, 80),
              arm,
              controlVersion: Math.floor(controlVersion),
              ...(candidateId ? { candidateId } : {}),
            },
          }
        })()
      : {}),
    ...(autoApplied ? { autoApplied } : {}),
    ...(Array.isArray(record.appliedItems)
      ? {
          appliedItems: (record.appliedItems as unknown[])
            .filter((item): item is Record<string, unknown> => (
              Boolean(item) && typeof item === 'object' && typeof (item as Record<string, unknown>).itemId === 'string'
            ))
            .slice(-30)
            .map((item) => ({
              itemId: item.itemId as string,
              action: ['archived', 'snoozed', 'task_created'].includes(item.action as string)
                ? item.action as 'archived' | 'snoozed' | 'task_created'
                : 'task_created',
              mode: item.mode === 'manual' ? 'manual' as const : 'automatic' as const,
              at: typeof item.at === 'string' ? item.at : String(record.ranAt ?? ''),
              ...(typeof item.error === 'string' && item.error ? { error: item.error.slice(0, 200) } : {}),
            })),
        }
      : {}),
  }
}

function parseState(raw: string | null | undefined): InboxPatrolState {
  if (!raw) return emptyState()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyState()
    const record = parsed as Record<string, unknown>
    const agents: Record<string, InboxPatrolDigest> = {}
    const history: Record<string, InboxPatrolDigest[]> = {}
    const policies: Record<string, InboxPatrolPolicy> = {}
    const policyHistory: Record<string, InboxPatrolPolicyRevision[]> = {}
    const experiments: Record<string, InboxPatrolPolicyExperiment[]> = {}
    if (record.agents && typeof record.agents === 'object' && !Array.isArray(record.agents)) {
      for (const [agentId, value] of Object.entries(record.agents as Record<string, unknown>)) {
        const digest = parseDigest(agentId, value)
        if (digest) agents[agentId] = digest
      }
    }
    if (record.history && typeof record.history === 'object' && !Array.isArray(record.history)) {
      for (const [agentId, value] of Object.entries(record.history as Record<string, unknown>)) {
        if (!agentId || !Array.isArray(value)) continue
        const digests = value
          .map((entry) => parseDigest(agentId, entry))
          .filter((digest): digest is InboxPatrolDigest => Boolean(digest))
          .slice(0, INBOX_PATROL_MAX_HISTORY)
        if (digests.length > 0) history[agentId] = digests
      }
    }
    if (record.policies && typeof record.policies === 'object' && !Array.isArray(record.policies)) {
      for (const [agentId, value] of Object.entries(record.policies as Record<string, unknown>)) {
        if (agentId) policies[agentId] = normalizeInboxPatrolPolicy(value)
      }
    }
    if (
      record.policyHistory
      && typeof record.policyHistory === 'object'
      && !Array.isArray(record.policyHistory)
    ) {
      for (const [agentId, value] of Object.entries(record.policyHistory as Record<string, unknown>)) {
        if (!agentId || !Array.isArray(value)) continue
        const revisions = value
          .map((entry) => parsePolicyRevision(entry))
          .filter((revision): revision is InboxPatrolPolicyRevision => Boolean(revision))
          .slice(0, INBOX_PATROL_POLICY_MAX_HISTORY)
        if (revisions.length > 0) policyHistory[agentId] = revisions
      }
    }
    if (
      record.experiments
      && typeof record.experiments === 'object'
      && !Array.isArray(record.experiments)
    ) {
      for (const [agentId, value] of Object.entries(
        record.experiments as Record<string, unknown>
      )) {
        if (!agentId || !Array.isArray(value)) continue
        const entries = value
          .map((entry) => parsePolicyExperiment(entry))
          .filter((experiment): experiment is InboxPatrolPolicyExperiment => Boolean(experiment))
          .slice(0, INBOX_PATROL_EXPERIMENT_MAX_HISTORY)
        if (entries.length > 0) experiments[agentId] = entries
      }
    }
    return { agents, history, policies, policyHistory, experiments }
  } catch {
    return emptyState()
  }
}

async function loadInboxPatrolState(userId: string): Promise<InboxPatrolState> {
  if (!userId) return emptyState()
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: PERSONAL_INBOX_PATROL_PREF_KEY } },
    select: { value: true },
  }).catch(() => null)
  return parseState(pref?.value)
}

async function saveInboxPatrolStateRaw(userId: string, state: InboxPatrolState): Promise<void> {
  if (!userId) return
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: PERSONAL_INBOX_PATROL_PREF_KEY } },
    create: { userId, key: PERSONAL_INBOX_PATROL_PREF_KEY, value: JSON.stringify(state) },
    update: { value: JSON.stringify(state) },
  }).catch(() => {})
}

async function saveInboxPatrolState(userId: string, agentId: string, digest: InboxPatrolDigest): Promise<void> {
  if (!userId) return
  const state = await loadInboxPatrolState(userId)
  const ordered = Object.entries(state.agents).filter(([id]) => id !== agentId)
  ordered.push([agentId, digest])
  const agents: Record<string, InboxPatrolDigest> = {}
  for (const [id, value] of ordered.slice(-INBOX_PATROL_MAX_AGENTS)) {
    agents[id] = value
  }
  const history: Record<string, InboxPatrolDigest[]> = {}
  for (const [id, entries] of Object.entries(state.history)) {
    if (id !== agentId && entries.length > 0) history[id] = entries
  }
  const previous = state.history[agentId] ?? []
  history[agentId] = [digest, ...previous.filter((entry) => entry.ranAt !== digest.ranAt)]
    .slice(0, INBOX_PATROL_MAX_HISTORY)
  await saveInboxPatrolStateRaw(userId, {
    agents,
    history,
    policies: state.policies,
    policyHistory: state.policyHistory,
    experiments: state.experiments,
  })
}

function policyFromState(state: InboxPatrolState, agentId: string): InboxPatrolPolicy {
  return state.policies[agentId]
    ? normalizeInboxPatrolPolicy(state.policies[agentId])
    : { ...DEFAULT_INBOX_PATROL_POLICY }
}

export async function getInboxPatrolPolicy(agentId: string): Promise<InboxPatrolPolicy> {
  if (!agentId) return { ...DEFAULT_INBOX_PATROL_POLICY }
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return { ...DEFAULT_INBOX_PATROL_POLICY }
  const state = await loadInboxPatrolState(ownerId)
  return policyFromState(state, agentId)
}

export async function getInboxPatrolOverview(
  agentId: string,
  limit = INBOX_PATROL_MAX_HISTORY
): Promise<{
  history: InboxPatrolDigest[]
  policy: InboxPatrolPolicy
  policyHistory: InboxPatrolPolicyRevision[]
  experiments: InboxPatrolPolicyExperiment[]
}> {
  const fallback = {
    history: [] as InboxPatrolDigest[],
    policy: { ...DEFAULT_INBOX_PATROL_POLICY },
    policyHistory: [] as InboxPatrolPolicyRevision[],
    experiments: [] as InboxPatrolPolicyExperiment[],
  }
  if (!agentId) return fallback
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return fallback
  const state = await loadInboxPatrolState(ownerId)
  const max = clampInt(limit, 1, INBOX_PATROL_MAX_HISTORY)
  const stored = state.history[agentId] ?? []
  const latest = state.agents[agentId]
  return {
    history: stored.length > 0 ? stored.slice(0, max) : latest ? [latest] : [],
    policy: policyFromState(state, agentId),
    policyHistory: state.policyHistory[agentId] ?? [],
    experiments: state.experiments[agentId] ?? [],
  }
}

export async function saveInboxPatrolPolicy(
  agentId: string,
  value: unknown,
  context: InboxPatrolPolicyChangeContext = {}
): Promise<InboxPatrolPolicy> {
  const policy = normalizeInboxPatrolPolicy(value)
  if (!agentId) return policy
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return policy
  const state = await loadInboxPatrolState(ownerId)
  const current = policyFromState(state, agentId)
  const existingHistory = state.policyHistory[agentId] ?? []
  const version = Math.max(
    current.version,
    existingHistory[0]?.version ?? current.version,
    existingHistory[0]?.policy.version ?? current.version
  ) + 1
  policy.version = version
  const revision: InboxPatrolPolicyRevision = {
    version,
    capturedAt: new Date().toISOString(),
    actor: parsePolicyActor(context.actor),
    previous: current,
    policy,
    ...(typeof context.recommendationReasonCode === 'string' && context.recommendationReasonCode.trim()
      ? { recommendationReasonCode: context.recommendationReasonCode.trim().slice(0, 80) }
      : {}),
    ...(Number.isFinite(Number(context.recommendationConfidence))
      ? {
          recommendationConfidence: Math.min(100, Math.max(
            0,
            Math.round(Number(context.recommendationConfidence))
          )),
        }
      : {}),
    ...(Number.isFinite(Number(context.rollbackFromVersion)) && Number(context.rollbackFromVersion) >= 1
      ? { rollbackFromVersion: Math.floor(Number(context.rollbackFromVersion)) }
      : {}),
  }
  const policies: Record<string, InboxPatrolPolicy> = {
    ...state.policies,
    [agentId]: policy,
  }
  const trimmed = Object.fromEntries(Object.entries(policies).slice(-INBOX_PATROL_MAX_AGENTS))
  state.policies = trimmed
  const policyHistory: Record<string, InboxPatrolPolicyRevision[]> = {}
  for (const [id, entries] of Object.entries(state.policyHistory)) {
    if (id !== agentId && entries.length > 0) policyHistory[id] = entries
  }
  policyHistory[agentId] = [revision, ...existingHistory].slice(
    0,
    INBOX_PATROL_POLICY_MAX_HISTORY
  )
  state.policyHistory = policyHistory
  const agentExperiments = state.experiments[agentId] ?? []
  if (agentExperiments.some((experiment) => experiment.status === 'running')) {
    const decidedAt = new Date().toISOString()
    state.experiments = {
      ...state.experiments,
      [agentId]: agentExperiments.map((experiment) => (
        experiment.status === 'running'
          ? {
              ...experiment,
              status: 'discarded',
              decidedAt,
              decisionReasonCode: 'policy_changed',
            }
          : experiment
      )),
    }
  }
  await saveInboxPatrolStateRaw(ownerId, state)
  return policy
}

export async function rollbackInboxPatrolPolicy(
  agentId: string,
  version: number
): Promise<InboxPatrolPolicy | null> {
  if (!agentId) return null
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return null
  const state = await loadInboxPatrolState(ownerId)
  const revision = (state.policyHistory[agentId] ?? [])
    .find((entry) => entry.version === Math.floor(version))
  if (!revision) return null
  return saveInboxPatrolPolicy(agentId, revision.policy, {
    actor: 'rollback',
    rollbackFromVersion: revision.version,
  })
}

export async function getInboxPatrolExperiments(
  agentId: string,
  limit = INBOX_PATROL_EXPERIMENT_MAX_HISTORY
): Promise<InboxPatrolPolicyExperiment[]> {
  if (!agentId) return []
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return []
  const state = await loadInboxPatrolState(ownerId)
  return (state.experiments[agentId] ?? []).slice(
    0,
    clampInt(limit, 1, INBOX_PATROL_EXPERIMENT_MAX_HISTORY)
  )
}

export async function startInboxPatrolExperiment(
  agentId: string,
  value: unknown,
  options: { now?: Date; maxDurationDays?: number } = {}
): Promise<InboxPatrolExperimentStartResult> {
  if (!agentId) return { ok: false, reason: 'owner_unavailable' }
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return { ok: false, reason: 'owner_unavailable' }
  const state = await loadInboxPatrolState(ownerId)
  const current = policyFromState(state, agentId)
  if (!current.enabled) return { ok: false, reason: 'policy_disabled' }
  const parsedCandidate = normalizeInboxPatrolPolicy(value)
  const candidatePolicy = normalizeInboxPatrolPolicy({
    ...parsedCandidate,
    version: current.version,
    enabled: true,
    maxPerRun: current.maxPerRun,
  })
  if (!inboxPatrolPoliciesDiffer(current, candidatePolicy)) {
    return { ok: false, reason: 'candidate_unchanged' }
  }
  const existing = state.experiments[agentId] ?? []
  if (existing.some((experiment) => experiment.status === 'running')) {
    return { ok: false, reason: 'experiment_already_running' }
  }
  const now = options.now ?? new Date()
  const experiment: InboxPatrolPolicyExperiment = {
    id: `patrol-exp-${randomUUID().slice(0, 8)}`,
    status: 'running',
    startedAt: now.toISOString(),
    maxDurationDays: normalizeInboxPatrolExperimentMaxDurationDays(options.maxDurationDays),
    controlVersion: current.version,
    controlPolicy: normalizeInboxPatrolPolicy(current),
    candidatePolicy,
    candidateFingerprint: inboxPatrolExperimentCandidateFingerprint(candidatePolicy),
  }
  state.experiments = {
    ...state.experiments,
    [agentId]: [experiment, ...existing].slice(0, INBOX_PATROL_EXPERIMENT_MAX_HISTORY),
  }
  await saveInboxPatrolStateRaw(ownerId, state)
  return { ok: true, experiment }
}

export async function startInboxPatrolExperimentSeries(
  agentId: string,
  candidateValues: unknown[],
  options: { now?: Date; maxDurationDays?: number } = {}
): Promise<InboxPatrolExperimentSeriesStartResult> {
  if (!agentId) return { ok: false, reason: 'owner_unavailable' }
  if (
    !Array.isArray(candidateValues)
    || candidateValues.length < INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES
    || candidateValues.length > INBOX_PATROL_EXPERIMENT_MAX_CANDIDATES
  ) {
    return { ok: false, reason: 'candidate_count_invalid' }
  }
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return { ok: false, reason: 'owner_unavailable' }
  const state = await loadInboxPatrolState(ownerId)
  const current = policyFromState(state, agentId)
  if (!current.enabled) return { ok: false, reason: 'policy_disabled' }
  const existing = state.experiments[agentId] ?? []
  if (existing.some((experiment) => experiment.status === 'running')) {
    return { ok: false, reason: 'experiment_already_running' }
  }
  const candidates: InboxPatrolPolicyExperimentCandidate[] = []
  const seenFingerprints = new Set<string>()
  for (const value of candidateValues) {
    const parsed = normalizeInboxPatrolPolicy(value)
    const candidatePolicy = normalizeInboxPatrolPolicy({
      ...parsed,
      version: current.version,
      enabled: true,
      maxPerRun: current.maxPerRun,
    })
    if (!inboxPatrolPoliciesDiffer(current, candidatePolicy)) {
      return { ok: false, reason: 'candidate_unchanged' }
    }
    const fingerprint = inboxPatrolExperimentCandidateFingerprint(candidatePolicy)
    if (seenFingerprints.has(fingerprint)) {
      return { ok: false, reason: 'candidate_duplicate' }
    }
    seenFingerprints.add(fingerprint)
    candidates.push({
      id: `candidate-${candidates.length + 1}`,
      policy: candidatePolicy,
      fingerprint,
    })
  }
  const now = options.now ?? new Date()
  const explorationBudget = summarizeExplorationBudget(
    await resolvePersonalExplorationBudget(agentId, { now })
  )
  const first = candidates[0]
  const experiment: InboxPatrolPolicyExperiment = {
    id: `patrol-exp-${randomUUID().slice(0, 8)}`,
    status: 'running',
    startedAt: now.toISOString(),
    maxDurationDays: normalizeInboxPatrolExperimentMaxDurationDays(options.maxDurationDays),
    controlVersion: current.version,
    controlPolicy: normalizeInboxPatrolPolicy(current),
    candidatePolicy: first.policy,
    candidateFingerprint: first.fingerprint,
    candidates,
    ...(explorationBudget ? { explorationBudget } : {}),
  }
  state.experiments = {
    ...state.experiments,
    [agentId]: [experiment, ...existing].slice(0, INBOX_PATROL_EXPERIMENT_MAX_HISTORY),
  }
  await saveInboxPatrolStateRaw(ownerId, state)
  return { ok: true, experiment }
}

export async function adoptInboxPatrolExperiment(
  agentId: string,
  experimentId: string,
  context: InboxPatrolExperimentDecisionContext = {}
): Promise<InboxPatrolExperimentDecisionResult> {
  if (!agentId) return { ok: false, reason: 'owner_unavailable' }
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return { ok: false, reason: 'owner_unavailable' }
  const state = await loadInboxPatrolState(ownerId)
  const entries = state.experiments[agentId] ?? []
  const target = entries.find((experiment) => experiment.id === experimentId)
  if (!target) return { ok: false, reason: 'experiment_not_found' }
  if (target.status !== 'running') return { ok: false, reason: 'experiment_not_running' }
  let selectedCandidate: InboxPatrolPolicyExperimentCandidate | undefined
  if (target.candidates && target.candidates.length > 0) {
    const requestedCandidateId = (
      context.candidateId?.trim()
      || context.evaluation?.series?.recommendedCandidateId?.trim()
      || target.candidates[0].id
    )
    selectedCandidate = target.candidates.find(
      (candidate) => candidate.id === requestedCandidateId
    )
    if (!selectedCandidate) return { ok: false, reason: 'candidate_not_found' }
  }
  const now = context.now ?? new Date()
  const adoptedBeforeSave: InboxPatrolPolicyExperiment = {
    ...target,
    status: 'adopted',
    decidedAt: now.toISOString(),
    ...(selectedCandidate ? { adoptedCandidateId: selectedCandidate.id } : {}),
    decisionReasonCode: context.reasonCode?.trim().slice(0, 80) || 'experiment_adopt',
    ...(Number.isFinite(Number(context.confidence))
      ? {
          decisionConfidence: Math.min(100, Math.max(
            0,
            Math.round(Number(context.confidence))
          )),
        }
      : {}),
  }
  state.experiments = {
    ...state.experiments,
    [agentId]: entries.map((experiment) => (
      experiment.id === experimentId ? adoptedBeforeSave : experiment
    )),
  }
  await saveInboxPatrolStateRaw(ownerId, state)
  const policy = await saveInboxPatrolPolicy(
    agentId,
    selectedCandidate?.policy ?? target.candidatePolicy,
    {
    actor: 'experiment',
    recommendationReasonCode: adoptedBeforeSave.decisionReasonCode,
    recommendationConfidence: adoptedBeforeSave.decisionConfidence,
    }
  )
  const latestState = await loadInboxPatrolState(ownerId)
  const latestEntries = latestState.experiments[agentId] ?? []
  const adoptedExperiment: InboxPatrolPolicyExperiment = {
    ...adoptedBeforeSave,
    adoptedVersion: policy.version,
  }
  if (latestEntries.some((experiment) => experiment.id === experimentId)) {
    latestState.experiments = {
      ...latestState.experiments,
      [agentId]: latestEntries.map((experiment) => (
        experiment.id === experimentId ? adoptedExperiment : experiment
      )),
    }
    await saveInboxPatrolStateRaw(ownerId, latestState)
  }
  await recordPatrolExperimentOutcome({
    agentId,
    experiment: adoptedExperiment,
    decision: 'adopted',
    evaluation: context.evaluation,
  })
  return { ok: true, experiment: adoptedExperiment, policy }
}

export async function discardInboxPatrolExperiment(
  agentId: string,
  experimentId: string,
  context: InboxPatrolExperimentDecisionContext = {}
): Promise<InboxPatrolExperimentDecisionResult> {
  if (!agentId) return { ok: false, reason: 'owner_unavailable' }
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  if (!ownerId) return { ok: false, reason: 'owner_unavailable' }
  const state = await loadInboxPatrolState(ownerId)
  const entries = state.experiments[agentId] ?? []
  const target = entries.find((experiment) => experiment.id === experimentId)
  if (!target) return { ok: false, reason: 'experiment_not_found' }
  if (target.status !== 'running') return { ok: false, reason: 'experiment_not_running' }
  const now = context.now ?? new Date()
  const discarded: InboxPatrolPolicyExperiment = {
    ...target,
    status: 'discarded',
    decidedAt: now.toISOString(),
    decisionReasonCode: context.reasonCode?.trim().slice(0, 80) || 'experiment_stopped',
    ...(Number.isFinite(Number(context.confidence))
      ? {
          decisionConfidence: Math.min(100, Math.max(
            0,
            Math.round(Number(context.confidence))
          )),
        }
      : {}),
  }
  state.experiments = {
    ...state.experiments,
    [agentId]: entries.map((experiment) => (
      experiment.id === experimentId ? discarded : experiment
    )),
  }
  await saveInboxPatrolStateRaw(ownerId, state)
  await recordPatrolExperimentOutcome({
    agentId,
    experiment: discarded,
    decision: 'discarded',
    evaluation: context.evaluation,
  })
  return { ok: true, experiment: discarded }
}

export async function getInboxPatrolDigest(agentId: string): Promise<InboxPatrolDigest | null> {
  if (!agentId) return null
  const ownerId = await resolveAgentPushOwner(agentId)
  if (!ownerId) return null
  const state = await loadInboxPatrolState(ownerId)
  return state.agents[agentId] ?? null
}

export async function getInboxPatrolHistory(
  agentId: string,
  limit = INBOX_PATROL_MAX_HISTORY
): Promise<InboxPatrolDigest[]> {
  if (!agentId) return []
  const ownerId = await resolveAgentPushOwner(agentId)
  if (!ownerId) return []
  const state = await loadInboxPatrolState(ownerId)
  const max = clampInt(limit, 1, INBOX_PATROL_MAX_HISTORY)
  const stored = state.history[agentId] ?? []
  if (stored.length > 0) return stored.slice(0, max)
  const latest = state.agents[agentId]
  return latest ? [latest] : []
}

export interface InboxPatrolApplyOptions {
  applyArchive?: boolean
  applyTask?: boolean
  applySnooze?: boolean
  snoozeHours?: number
  itemIds?: string[]
}

async function recordPatrolApplyOutcome(input: {
  agentId: string
  digest: InboxPatrolDigest
  applied: ApplyInboxTriageResult
  automatic: boolean
}): Promise<void> {
  if (input.applied.processed <= 0) return
  const mode = input.automatic ? 'automatic' : 'manual'
  await recordPersonalOutcome({
    agentId: input.agentId,
    source: 'inbox_patrol_applied',
    sourceId: `${input.agentId}:${input.digest.ranAt}:${mode}`,
    inputSummary: `巡检建议已${input.automatic ? '自动' : '确认'}应用：${input.applied.processed} 条`,
    category: 'personal_patrol_apply',
    outcome: {
      mode,
      dateKey: input.digest.dateKey,
      ranAt: input.digest.ranAt,
      ...(input.digest.policyVersion
        ? { policyVersion: input.digest.policyVersion }
        : {}),
      ...(input.digest.policyExperiment
        ? {
            policyExperiment: {
              id: input.digest.policyExperiment.id,
              arm: input.digest.policyExperiment.arm,
              controlVersion: input.digest.policyExperiment.controlVersion,
              ...(input.digest.policyExperiment.candidateId
                ? { candidateId: input.digest.policyExperiment.candidateId }
                : {}),
            },
          }
        : {}),
      ...(input.digest.explorationBudget
        ? { explorationBudget: input.digest.explorationBudget }
        : {}),
      processed: input.applied.processed,
      archived: input.applied.archived,
      tasksCreated: input.applied.tasksCreated,
      snoozed: input.applied.snoozed,
      skipped: input.applied.skipped,
      errors: input.applied.errors.length,
      items: input.applied.actions.slice(0, 10).map((action) => ({
        itemId: action.itemId,
        action: action.action,
      })),
      auditItems: input.digest.appliedItems?.slice(-10) ?? [],
    },
  }).catch(() => {})
}

async function recordPatrolExperimentOutcome(input: {
  agentId: string
  experiment: InboxPatrolPolicyExperiment
  decision: 'adopted' | 'discarded'
  evaluation?: InboxPatrolPolicyExperimentEvaluation
}): Promise<void> {
  await recordPersonalOutcome({
    agentId: input.agentId,
    source: 'patrol_experiment_decided',
    sourceId: `${input.agentId}:${input.experiment.id}:${input.decision}`,
    inputSummary: input.decision === 'adopted'
      ? `巡检策略${input.experiment.candidates ? '多候选' : ' A/B '}实验候选已采纳：v${input.experiment.controlVersion} → v${input.experiment.adoptedVersion ?? '?'}`
      : `巡检策略${input.experiment.candidates ? '多候选' : ' A/B '}实验已停止：保留 v${input.experiment.controlVersion}`,
    category: 'personal_patrol_experiment',
    outcome: {
      experimentId: input.experiment.id,
      status: input.experiment.status,
      decision: input.decision,
      controlVersion: input.experiment.controlVersion,
      maxDurationDays: input.experiment.maxDurationDays,
      candidateFingerprint: input.experiment.candidateFingerprint,
      ...(input.experiment.candidates
        ? { candidateCount: input.experiment.candidates.length }
        : {}),
      ...(input.experiment.adoptedCandidateId
        ? {
            adoptedCandidateId: input.experiment.adoptedCandidateId,
            adoptedCandidateFingerprint: input.experiment.candidates?.find(
              (candidate) => candidate.id === input.experiment.adoptedCandidateId
            )?.fingerprint,
          }
        : {}),
      ...(input.experiment.decidedAt ? { decidedAt: input.experiment.decidedAt } : {}),
      ...(input.experiment.decisionReasonCode
        ? { reasonCode: input.experiment.decisionReasonCode }
        : {}),
      ...(input.experiment.decisionConfidence !== undefined
        ? { confidence: input.experiment.decisionConfidence }
        : {}),
      ...(input.experiment.adoptedVersion !== undefined
        ? { adoptedVersion: input.experiment.adoptedVersion }
        : {}),
      ...(input.evaluation?.series?.explorationBudget || input.experiment.explorationBudget
        ? {
            explorationBudget: input.evaluation?.series?.explorationBudget
              ?? input.experiment.explorationBudget,
          }
        : {}),
      ...(input.evaluation
        ? {
            controlQualityScore: input.evaluation.controlQualityScore,
            candidateQualityScore: input.evaluation.candidateQualityScore,
            qualityDelta: input.evaluation.qualityDelta,
            controlAdoptionRate: input.evaluation.controlAdoptionRate,
            candidateAdoptionRate: input.evaluation.candidateAdoptionRate,
            adoptionDelta: input.evaluation.adoptionDelta,
          }
        : {}),
      ...(input.evaluation?.series
        ? {
            series: {
              action: input.evaluation.series.action,
              selectedCandidateId: input.evaluation.series.selectedCandidateId,
              recommendedCandidateId: input.evaluation.series.recommendedCandidateId,
              currentCandidateId: input.evaluation.series.currentCandidateId,
              earlyConverged: input.evaluation.series.earlyConverged,
              exploredCandidates: input.evaluation.series.exploredCandidates,
              totalCandidates: input.evaluation.series.totalCandidates,
              candidates: input.evaluation.series.candidates.map((candidate) => ({
                candidateId: candidate.candidateId,
                runs: candidate.runs,
                autoApplied: candidate.autoApplied,
                manualApplied: candidate.manualApplied,
                waiting: candidate.waiting,
                failed: candidate.failed,
                adoptionRate: candidate.adoptionRate,
                qualityScore: candidate.qualityScore,
                adoptionDelta: candidate.adoptionDelta,
                qualityDelta: candidate.qualityDelta,
                banditScore: candidate.banditScore,
                family: candidate.family,
                historySource: candidate.historySource,
                historyStatus: candidate.historyStatus,
                selected: candidate.selected,
                recommended: candidate.recommended,
              })),
            },
          }
        : {}),
    },
  }).catch(() => {})
}

async function applyPatrolPendingItems(input: {
  agentId: string
  digest: InboxPatrolDigest
  itemIds: string[]
  options: InboxPatrolApplyOptions
  automatic: boolean
}): Promise<ApplyInboxTriageResult> {
  const mode = input.automatic ? 'automatic' : 'manual'
  const at = new Date().toISOString()
  const applied = await applyInboxTriageBatch(input.agentId, {
    itemIds: input.itemIds,
    applyArchive: input.options.applyArchive !== false,
    applyTask: input.options.applyTask !== false,
    applySnooze: input.options.applySnooze === true,
    snoozeHours: input.options.snoozeHours,
  })
  const processedIds = new Set(applied.actions.map((action) => action.itemId))
  const modeValue = mode as 'automatic' | 'manual'
  const auditItems: InboxPatrolDigest['appliedItems'] = [
    ...applied.actions.map((action) => ({
      itemId: action.itemId,
      action: action.action,
      mode: modeValue,
      at,
    })),
    ...applied.errors.map((error) => ({
      itemId: error.itemId,
      action: 'task_created' as const,
      mode: modeValue,
      at,
      error: error.message,
    })),
  ]
  input.digest.appliedItems = [
    ...(input.digest.appliedItems ?? []),
    ...auditItems.filter((item, index, entries) => entries.findIndex((entry) => (
      entry.itemId === item.itemId && entry.mode === item.mode
    )) === index),
  ].slice(-30)
  if (processedIds.size > 0) {
    input.digest.pendingConfirm = input.digest.pendingConfirm
      .filter((item) => !processedIds.has(item.itemId))
    input.digest.applyCandidates = input.digest.applyCandidates
      .filter((item) => !processedIds.has(item.itemId))
    await recordPatrolApplyOutcome({
      agentId: input.agentId,
      digest: input.digest,
      applied,
      automatic: input.automatic,
    })
  }
  return applied
}

/**
 * 按用户确认，把最近一次巡检摘要中的低风险建议批量应用（归档/转任务/可选静音）。
 * 回复、合并建议不会被自动处理；处理成功的条目会从最新摘要的待确认列表中移除。
 */
export async function applyInboxPatrolDigest(
  agentId: string,
  options: InboxPatrolApplyOptions = {}
): Promise<{ applied: ApplyInboxTriageResult | null; digest: InboxPatrolDigest | null }> {
  if (!agentId) return { applied: null, digest: null }
  const ownerId = await resolveAgentPushOwner(agentId)
  if (!ownerId) return { applied: null, digest: null }
  const state = await loadInboxPatrolState(ownerId)
  const digest = state.agents[agentId] ?? null
  if (!digest || (digest.pendingConfirm.length === 0 && digest.applyCandidates.length === 0)) {
    return { applied: null, digest }
  }
  const pendingIds = new Set([
    ...digest.pendingConfirm.map((item) => item.itemId),
    ...digest.applyCandidates.map((item) => item.itemId),
  ])
  const requested = Array.isArray(options.itemIds) && options.itemIds.length > 0
    ? options.itemIds.filter((id) => typeof id === 'string' && pendingIds.has(id)).slice(0, 30)
    : Array.from(pendingIds).slice(0, 30)
  if (requested.length === 0) {
    return { applied: null, digest }
  }
  const applied = await applyPatrolPendingItems({
    agentId,
    digest,
    itemIds: requested,
    options,
    automatic: false,
  })
  if (applied.processed === 0) {
    return { applied, digest }
  }
  const updatedDigest = digest
  state.agents[agentId] = updatedDigest
  const storedHistory = state.history[agentId]
  if (storedHistory && storedHistory.length > 0 && storedHistory[0].ranAt === digest.ranAt) {
    state.history[agentId] = [updatedDigest, ...storedHistory.slice(1)]
  }
  await saveInboxPatrolStateRaw(ownerId, state)
  return { applied, digest: updatedDigest }
}

function itemFromTriage(
  item: { id: string; title: string; source: string; priority: string },
  triage: {
    summary?: string
    priority?: string
    actionType?: string
    linkedGoalId?: string
    duplicateOf?: string
    replyDraft?: string
  },
  reason: string
): InboxPatrolItem {
  return {
    itemId: item.id,
    title: typeof item.title === 'string' ? item.title.slice(0, 200) : '',
    priority: normalizePriority(triage.priority ?? item.priority),
    actionType: normalizeAction(triage.actionType),
    summary: typeof triage.summary === 'string' ? triage.summary.slice(0, 600) : '',
    reason,
    source: typeof item.source === 'string' ? item.source.slice(0, 40) : '',
    duplicateOf: typeof triage.duplicateOf === 'string' ? triage.duplicateOf.slice(0, 100) : '',
    linkedGoalId: typeof triage.linkedGoalId === 'string' ? triage.linkedGoalId.slice(0, 100) : '',
    hasReplyDraft: typeof triage.replyDraft === 'string' && triage.replyDraft.trim().length > 0,
  }
}

/**
 * 每日主动巡检：读取高优未处理收件，自动分诊未分诊或已过期的条目，
 * 再把需要用户确认的建议汇总成“待确认分诊摘要”，并为 `inbox_patrol` 事件推送一条摘要。
 * 不会自动归档、转任务、合并或发送回复。
 */
export async function runInboxPatrolForAgent(
  agentId: string,
  options: { now?: Date; maxTriage?: number; maxPending?: number } = {}
): Promise<InboxPatrolDigest> {
  const now = options.now ?? new Date()
  const dateKey = inboxPatrolDateKey(now)
  const maxTriage = clampInt(options.maxTriage ?? INBOX_PATROL_MAX_TRIAGE, 1, 5)
  const maxPending = clampInt(options.maxPending ?? INBOX_PATROL_MAX_PENDING, 1, 10)
  const ownerId = await resolveAgentPushOwner(agentId).catch(() => null)
  const rows = await db.personalInboxItem.findMany({
    where: {
      agentId,
      status: { in: ['unread', 'reading'] },
      priority: { in: ['high', 'urgent'] },
    },
    orderBy: [
      { priority: 'desc' },
      { dueAt: { sort: 'asc', nulls: 'last' } },
      { occurredAt: { sort: 'desc', nulls: 'last' } },
    ],
    take: 30,
  }).catch(() => [] as PatrolInboxRow[]) as PatrolInboxRow[]

  const nowMs = now.getTime()
  const candidates: Array<{
    id: string
    priority: string
    untriaged: boolean
    stale: boolean
    dueSoon: boolean
  }> = []
  const suggestions = new Map<string, InboxPatrolItem>()

  for (const row of rows) {
    const itemPriority = normalizePriority(row.priority)
    const triage = parseTriage(readMetadata(row.metadata).triage, itemPriority)
    const generatedAtMs = triage?.generatedAt ? new Date(triage.generatedAt).getTime() : 0
    const updatedAtMs = row.updatedAt instanceof Date ? row.updatedAt.getTime() : 0
    const untriaged = !triage
    const stale = Boolean(
      triage
      && (!Number.isFinite(generatedAtMs)
        || generatedAtMs <= 0
        || (updatedAtMs > 0 && updatedAtMs - generatedAtMs > STALE_TOLERANCE_MS))
    )
    const dueAtMs = row.dueAt instanceof Date ? row.dueAt.getTime() : 0
    const dueSoon = Boolean(dueAtMs > 0 && dueAtMs <= nowMs + 24 * 3_600_000)
    candidates.push({
      id: row.id,
      priority: itemPriority,
      untriaged,
      stale,
      dueSoon,
    })
    if (triage && !stale) {
      suggestions.set(row.id, itemFromTriage(row, triage, ''))
    }
  }

  const needTriage = candidates.filter((candidate) => candidate.untriaged || candidate.stale)
  let triageIds: string[] = []
  if (needTriage.length > 0) {
    try {
      triageIds = selectPatrolTriageIdsWithMoonBit(candidates, maxTriage)
    } catch {
      triageIds = []
    }
  }

  let triaged = 0
  let failed = 0
  for (const itemId of triageIds) {
    try {
      const result = await triageInboxItem(agentId, itemId)
      if (!result) {
        failed += 1
        continue
      }
      const triageRecord = result.triage as InboxTriage | undefined
      suggestions.set(itemId, itemFromTriage(
        result.item,
        triageRecord ?? {},
        ''
      ))
      triaged += 1
    } catch {
      failed += 1
    }
  }

  const allSuggestions = Array.from(suggestions.values())
  const counts = emptyCounts()
  for (const suggestion of allSuggestions) {
    counts[suggestion.actionType] += 1
  }
  const applyCandidates = allSuggestions.filter((suggestion) => (
    !suggestion.duplicateOf
    && (suggestion.actionType === 'archive' || suggestion.actionType === 'task')
  ))

  let pendingConfirm: InboxPatrolItem[] = []
  if (allSuggestions.length > 0) {
    try {
      const selected = selectPatrolPendingWithMoonBit(
        allSuggestions.map((suggestion) => ({
          id: suggestion.itemId,
          priority: suggestion.priority,
          action: suggestion.actionType,
          duplicate: Boolean(suggestion.duplicateOf),
        })),
        maxPending
      )
      const byId = new Map(allSuggestions.map((suggestion) => [suggestion.itemId, suggestion]))
      pendingConfirm = selected
        .map((entry) => {
          const suggestion = byId.get(entry.id)
          return suggestion ? { ...suggestion, reason: entry.reason } : null
        })
        .filter((item): item is InboxPatrolItem => Boolean(item))
    } catch {
      pendingConfirm = []
    }
  }

  const digest: InboxPatrolDigest = {
    agentId,
    dateKey,
    ranAt: now.toISOString(),
    scanned: rows.length,
    triaged,
    failed,
    remainingUntriaged: Math.max(0, needTriage.length - triageIds.length),
    pendingConfirm,
    applyCandidates,
    counts,
    pushed: false,
  }
  const explorationBudget = await resolvePersonalExplorationBudget(agentId, { now })
  digest.explorationBudget = summarizeExplorationBudget(explorationBudget)

  if (ownerId) {
    const overview = await getInboxPatrolOverview(agentId).catch(() => ({
      history: [] as InboxPatrolDigest[],
      policy: { ...DEFAULT_INBOX_PATROL_POLICY },
      policyHistory: [] as InboxPatrolPolicyRevision[],
      experiments: [] as InboxPatrolPolicyExperiment[],
    }))
    const policy = overview.policy
    const activeExperiment = overview.experiments.find(
      (experiment) => experiment.status === 'running'
    )
    let experimentConcluded = false
    let selectedCandidate: InboxPatrolPolicyExperimentCandidate | undefined
    if (
      activeExperiment?.candidates
      && activeExperiment.candidates.length >= INBOX_PATROL_EXPERIMENT_MIN_CANDIDATES
    ) {
      try {
        const summary = summarizeInboxPatrolPolicyExperimentSeries(
          activeExperiment,
          overview.history.map((entry) => ({
            ...entry,
            ...(entry.policyExperiment
              ? {
                  experiment: {
                    id: entry.policyExperiment.id,
                    arm: entry.policyExperiment.arm,
                    ...(entry.policyExperiment.candidateId
                      ? { candidateId: entry.policyExperiment.candidateId }
                      : {}),
                  },
                }
              : {}),
          }))
        )
        const selection = selectPatrolPolicyExperimentCandidateWithMoonBit({
          experimentId: activeExperiment.id,
          ...inboxPatrolExperimentTimeState(activeExperiment, now),
          minRunsPerCandidate: 4,
          explorationBudgetPercent: explorationBudget.percent,
          currentCandidateId: summary.currentCandidateId,
          control: summary.control,
          candidates: summary.candidates.map((candidate) => ({
            candidateId: candidate.candidateId,
            runs: candidate.runs,
            autoApplied: candidate.autoApplied,
            manualApplied: candidate.manualApplied,
            waiting: candidate.waiting,
            failed: candidate.failed,
          })),
        history: buildInboxPatrolBanditHistory(
          overview.experiments,
          await db.evaluationCandidate.findMany({
            where: {
              agentId,
              category: 'personal_patrol_experiment',
              outcome: { contains: '"sourceId":"' },
            },
            orderBy: { createdAt: 'desc' },
            take: 20,
            select: { outcome: true },
          }).catch(() => [])
        ),
        contexts: buildInboxPatrolCandidateContexts(activeExperiment),
        })
        if (selection.action === 'promote' || selection.action === 'stop') {
          experimentConcluded = true
        } else {
          selectedCandidate = activeExperiment.candidates.find(
            (candidate) => candidate.id === selection.selectedCandidateId
          ) ?? activeExperiment.candidates[0]
        }
      } catch {
        selectedCandidate = activeExperiment.candidates[0]
      }
    }
    const experimentArm = activeExperiment && !experimentConcluded
      ? assignInboxPatrolExperimentArm(activeExperiment.id, dateKey)
      : null
    const effectivePolicy = activeExperiment && experimentArm
      ? experimentArm === 'candidate'
        ? selectedCandidate?.policy ?? activeExperiment.candidatePolicy
        : activeExperiment.controlPolicy
      : policy
    digest.policyVersion = activeExperiment && !experimentConcluded
      ? activeExperiment.controlVersion
      : policy.version
    if (activeExperiment && experimentArm) {
      digest.policyExperiment = {
        id: activeExperiment.id,
        arm: experimentArm,
        controlVersion: activeExperiment.controlVersion,
        ...(experimentArm === 'candidate' && selectedCandidate
          ? { candidateId: selectedCandidate.id }
          : {}),
      }
    }
    if (
      digest.applyCandidates.length > 0
      && effectivePolicy.enabled
      && (effectivePolicy.autoArchive || effectivePolicy.autoTask)
    ) {
      try {
        const autoApplyIds = selectPatrolAutoApplyWithMoonBit(
          digest.applyCandidates.map((item) => ({
            id: item.itemId,
            priority: item.priority,
            action: item.actionType,
            duplicate: Boolean(item.duplicateOf),
            source: item.source || 'unknown',
          })),
          effectivePolicy.archiveMinPriority,
          effectivePolicy.taskMinPriority,
          Object.entries(effectivePolicy.sourceMinPriority).map(([source, minPriority]) => ({
            source,
            minPriority,
          })),
          effectivePolicy.autoArchive,
          effectivePolicy.autoTask,
          effectivePolicy.maxPerRun
        )
        if (autoApplyIds.length > 0) {
          const applied = await applyPatrolPendingItems({
            agentId,
            digest,
            itemIds: autoApplyIds,
            options: {
              applyArchive: effectivePolicy.autoArchive,
              applyTask: effectivePolicy.autoTask,
              applySnooze: false,
            },
            automatic: true,
          })
          if (applied.processed > 0) {
            const bySource: Record<string, number> = {}
            for (const action of applied.actions) {
              if (action.action === 'snoozed') continue
              const source = action.source || 'unknown'
              bySource[source] = (bySource[source] ?? 0) + 1
            }
            digest.autoApplied = {
              processed: applied.processed,
              archived: applied.archived,
              tasksCreated: applied.tasksCreated,
              skipped: applied.skipped,
              failed: applied.errors.length,
              policyVersion: digest.policyVersion,
              byAction: {
                archive: applied.archived,
                task: applied.tasksCreated,
              },
              bySource,
            }
          }
        }
      } catch {
        // 自动应用失败时保留巡检摘要，由用户手动确认。
      }
    }
  }

  if (digest.pendingConfirm.length > 0) {
    try {
      const result = await dispatchPersonalPush(agentId, 'inbox_patrol', `${agentId}:${dateKey}`, {
        kind: 'inbox_patrol',
        dateKey,
        count: digest.pendingConfirm.length,
        scanned: digest.scanned,
        triaged,
        items: digest.pendingConfirm.map((item) => ({
          itemId: item.itemId,
          title: item.title.slice(0, 160),
          priority: item.priority,
          actionType: item.actionType,
          reason: item.reason,
        })),
      }, now)
      digest.pushed = result.delivered + result.failed > 0
    } catch {
      digest.pushed = false
    }
  }

  if (ownerId) {
    await saveInboxPatrolState(ownerId, agentId, digest)
  }
  return digest
}

/**
 * 调度器每小时的自动巡检入口：本地时间 08:00 之后运行，每个智能体每天只跑一次。
 */
export async function runInboxPatrols(now = new Date()): Promise<InboxPatrolSweepResult> {
  const agents = await db.agent.findMany({
    where: { type: 'personal', status: 'active' },
    select: { id: true, createdBy: true },
    take: 200,
  }).catch(() => [] as Array<{ id: string; createdBy: string | null }>) as Array<{
    id: string
    createdBy: string | null
  }>
  if (now.getHours() < INBOX_PATROL_HOUR) {
    return { agents: agents.length, ran: 0, triaged: 0, pushed: 0, deliveryPending: 0 }
  }
  const dateKey = inboxPatrolDateKey(now)
  let ran = 0
  let triaged = 0
  let pushed = 0
  let deliveryPending = 0
  for (const agent of agents) {
    if (!agent.createdBy) continue
    try {
      const state = await loadInboxPatrolState(agent.createdBy)
      if (state.agents[agent.id]?.dateKey === dateKey) continue
      const digest = await runInboxPatrolForAgent(agent.id, { now })
      ran += 1
      triaged += digest.triaged
      if (digest.pushed) pushed += 1
      if (digest.pendingConfirm.length > 0 && !digest.pushed) deliveryPending += 1
    } catch {
      // 单个智能体巡检失败不影响其他智能体
    }
  }
  return { agents: agents.length, ran, triaged, pushed, deliveryPending }
}
