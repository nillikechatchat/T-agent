import {
  selectPatrolPendingWithMoonBit,
  selectPatrolTriageIdsWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'
import { db } from '@/lib/db'
import {
  applyInboxTriageBatch,
  triageInboxItem,
  type ApplyInboxTriageResult,
  type InboxPriority,
  type InboxTriage,
  type InboxTriageAction,
} from '@/lib/personal-inbox'
import { dispatchPersonalPush, resolveAgentPushOwner } from '@/lib/personal-push'

export const PERSONAL_INBOX_PATROL_PREF_KEY = 'personal.inboxPatrol'
export const INBOX_PATROL_HOUR = 8
export const INBOX_PATROL_MAX_TRIAGE = 3
export const INBOX_PATROL_MAX_PENDING = 5
export const INBOX_PATROL_MAX_AGENTS = 20
export const INBOX_PATROL_MAX_HISTORY = 10
const STALE_TOLERANCE_MS = 10_000

const PATROL_ACTIONS: readonly InboxTriageAction[] = ['reply', 'task', 'schedule', 'archive', 'merge']
const PATROL_PRIORITIES: readonly InboxPriority[] = ['low', 'medium', 'high', 'urgent']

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
  counts: InboxPatrolActionCounts
  pushed: boolean
}

export interface InboxPatrolSweepResult {
  agents: number
  ran: number
  triaged: number
  pushed: number
}

interface InboxPatrolState {
  agents: Record<string, InboxPatrolDigest>
  history: Record<string, InboxPatrolDigest[]>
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
  return { agents: {}, history: {} }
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

function parseDigest(agentId: string, value: unknown): InboxPatrolDigest | null {
  if (!agentId || !value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.dateKey !== 'string' || typeof record.ranAt !== 'string') return null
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
    return { agents, history }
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
  await saveInboxPatrolStateRaw(userId, { agents, history })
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
  if (!digest || digest.pendingConfirm.length === 0) {
    return { applied: null, digest }
  }
  const pendingIds = new Set(digest.pendingConfirm.map((item) => item.itemId))
  const requested = Array.isArray(options.itemIds) && options.itemIds.length > 0
    ? options.itemIds.filter((id) => typeof id === 'string' && pendingIds.has(id)).slice(0, 30)
    : Array.from(pendingIds).slice(0, 30)
  if (requested.length === 0) {
    return { applied: null, digest }
  }
  const applied = await applyInboxTriageBatch(agentId, {
    itemIds: requested,
    applyArchive: options.applyArchive !== false,
    applyTask: options.applyTask !== false,
    applySnooze: options.applySnooze === true,
    snoozeHours: options.snoozeHours,
  })
  const processedIds = new Set(applied.actions.map((action) => action.itemId))
  if (processedIds.size === 0) {
    return { applied, digest }
  }
  const updatedDigest: InboxPatrolDigest = {
    ...digest,
    pendingConfirm: digest.pendingConfirm.filter((item) => !processedIds.has(item.itemId)),
  }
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
    counts,
    pushed: false,
  }

  if (pendingConfirm.length > 0) {
    try {
      const result = await dispatchPersonalPush(agentId, 'inbox_patrol', `${agentId}:${dateKey}`, {
        kind: 'inbox_patrol',
        dateKey,
        count: pendingConfirm.length,
        scanned: digest.scanned,
        triaged,
        items: pendingConfirm.map((item) => ({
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
    return { agents: agents.length, ran: 0, triaged: 0, pushed: 0 }
  }
  const dateKey = inboxPatrolDateKey(now)
  let ran = 0
  let triaged = 0
  let pushed = 0
  for (const agent of agents) {
    if (!agent.createdBy) continue
    try {
      const state = await loadInboxPatrolState(agent.createdBy)
      if (state.agents[agent.id]?.dateKey === dateKey) continue
      const digest = await runInboxPatrolForAgent(agent.id, { now })
      ran += 1
      triaged += digest.triaged
      if (digest.pushed) pushed += 1
    } catch {
      // 单个智能体巡检失败不影响其他智能体
    }
  }
  return { agents: agents.length, ran, triaged, pushed }
}
