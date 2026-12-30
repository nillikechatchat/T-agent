import { createHash } from 'node:crypto'
import {
  selectInboxPushAlertsWithMoonBit,
  selectTriagePushResultsWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'
import { db } from '@/lib/db'
import {
  dispatchPersonalPush,
  hasSubscribedPushChannel,
  resolveAgentPushOwner,
} from '@/lib/personal-push'

export const PERSONAL_INBOX_PUSH_PREF_KEY = 'personal.inboxPush'
export const PERSONAL_INBOX_PUSH_WINDOW_MS = 12 * 3_600_000
export const PERSONAL_INBOX_PUSH_MAX_TRACKED = 120
export const PERSONAL_INBOX_PUSH_MAX_ITEMS = 5
export const PERSONAL_TRIAGE_PUSH_MAX_ITEMS = 3

const PRIORITY_RANK: Record<string, number> = {
  low: 0,
  medium: 1,
  high: 2,
  urgent: 3,
}

interface InboxPushState {
  notified: Record<string, { priority: string; at: string }>
}

interface InboxCandidateRow {
  id: string
  title: string
  priority: string
  source: string
  dueAt: Date | null
  metadata: string
}

export interface InboxPriorityNotifyResult {
  scanned: number
  alerted: number
  attempted: number
}

export interface InboxPrioritySweepResult {
  agents: number
  scanned: number
  alerted: number
  attempted: number
}

export interface TriagePushSuggestion {
  itemId: string
  title?: string
  priority?: string
  actionType?: string
  duplicateOf?: string
}

function emptyState(): InboxPushState {
  return { notified: {} }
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

function parseState(raw: string | null | undefined): InboxPushState {
  if (!raw) return emptyState()
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return emptyState()
    const notifiedRaw = (parsed as Record<string, unknown>).notified
    const notified: InboxPushState['notified'] = {}
    if (notifiedRaw && typeof notifiedRaw === 'object' && !Array.isArray(notifiedRaw)) {
      for (const [itemId, value] of Object.entries(notifiedRaw as Record<string, unknown>)) {
        if (!itemId || !value || typeof value !== 'object') continue
        const record = value as Record<string, unknown>
        if (typeof record.priority !== 'string' || typeof record.at !== 'string') continue
        notified[itemId] = { priority: record.priority, at: record.at }
      }
    }
    return { notified }
  } catch {
    return emptyState()
  }
}

async function loadInboxPushState(userId: string): Promise<InboxPushState> {
  if (!userId) return emptyState()
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: PERSONAL_INBOX_PUSH_PREF_KEY } },
    select: { value: true },
  }).catch(() => null)
  return parseState(pref?.value)
}

async function saveInboxPushState(userId: string, state: InboxPushState): Promise<void> {
  if (!userId) return
  const compact: InboxPushState['notified'] = {}
  for (const [itemId, value] of Object.entries(state.notified).slice(-PERSONAL_INBOX_PUSH_MAX_TRACKED)) {
    compact[itemId] = value
  }
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: PERSONAL_INBOX_PUSH_PREF_KEY } },
    create: {
      userId,
      key: PERSONAL_INBOX_PUSH_PREF_KEY,
      value: JSON.stringify({ notified: compact }),
    },
    update: { value: JSON.stringify({ notified: compact }) },
  }).catch(() => {})
}

function shortHash(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, 24)
}

/**
 * 扫描单个智能体最近 12 小时内未读的高优先级收件箱事件，
 * 由 MoonBit 组件排序筛选后合并成一条 `inbox_priority` 推送。
 * 已通知过同级别事件会记录在偏好里，只有优先级升级才会再次通知；
 * 免打扰或没有可投递通道时不会记为已通知，等待下一个扫描周期重试。
 */
export async function notifyInboxPriorityForAgent(
  agentId: string,
  now = new Date()
): Promise<InboxPriorityNotifyResult> {
  const empty = { scanned: 0, alerted: 0, attempted: 0 }
  if (!agentId) return empty
  const ownerId = await resolveAgentPushOwner(agentId)
  if (!ownerId) return empty
  const subscribed = await hasSubscribedPushChannel(ownerId, 'inbox_priority').catch(() => false)
  if (!subscribed) return empty
  const windowStart = new Date(now.getTime() - PERSONAL_INBOX_PUSH_WINDOW_MS)
  const items = await db.personalInboxItem.findMany({
    where: {
      agentId,
      status: 'unread',
      priority: { in: ['high', 'urgent'] },
      updatedAt: { gte: windowStart },
    },
    orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
    take: 30,
    select: {
      id: true,
      title: true,
      priority: true,
      source: true,
      dueAt: true,
      metadata: true,
    },
  }).catch(() => [] as InboxCandidateRow[]) as InboxCandidateRow[]
  if (items.length === 0) return empty
  const state = await loadInboxPushState(ownerId)
  const nowMs = now.getTime()
  const candidates: Array<{
    id: string
    title: string
    priority: string
    source: string
    action: string
    dueWithinHour: boolean
    escalated: boolean
    duplicate: boolean
  }> = []
  for (const item of items) {
    const priority = typeof item.priority === 'string' ? item.priority : 'medium'
    const rank = PRIORITY_RANK[priority] ?? 0
    if (rank < (PRIORITY_RANK.high ?? 2)) continue
    const notified = state.notified[item.id]
    const notifiedRank = notified ? (PRIORITY_RANK[notified.priority] ?? 0) : 0
    if (notified && rank <= notifiedRank) continue
    const metadata = readMetadata(item.metadata)
    const triage = metadata.triage && typeof metadata.triage === 'object' && !Array.isArray(metadata.triage)
      ? metadata.triage as Record<string, unknown>
      : null
    const action = triage && typeof triage.actionType === 'string' ? triage.actionType : ''
    const duplicate = Boolean(
      triage && typeof triage.duplicateOf === 'string' && triage.duplicateOf.trim()
    )
    const dueAt = item.dueAt instanceof Date ? item.dueAt : null
    const dueWithinHour = Boolean(dueAt && dueAt.getTime() <= nowMs + 3_600_000)
    candidates.push({
      id: item.id,
      title: typeof item.title === 'string' ? item.title : '',
      priority,
      source: typeof item.source === 'string' ? item.source : '',
      action,
      dueWithinHour,
      escalated: Boolean(notified) && rank > notifiedRank,
      duplicate,
    })
  }
  if (candidates.length === 0) return { scanned: items.length, alerted: 0, attempted: 0 }
  const alerts = selectInboxPushAlertsWithMoonBit(
    candidates.map((candidate) => ({
      id: candidate.id,
      priority: candidate.priority,
      source: candidate.source,
      action: candidate.action,
      dueWithinHour: candidate.dueWithinHour,
      escalated: candidate.escalated,
      duplicate: candidate.duplicate,
    })),
    PERSONAL_INBOX_PUSH_MAX_ITEMS
  )
  if (alerts.length === 0) return { scanned: items.length, alerted: 0, attempted: 0 }
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]))
  const payloadItems = alerts.map((alert) => {
    const candidate = byId.get(alert.id)
    return {
      id: alert.id,
      title: (candidate?.title || '').slice(0, 160),
      priority: candidate?.priority || 'high',
      source: candidate?.source || '',
      reason: alert.reason,
      score: alert.score,
    }
  })
  const dedupeKey = `inbox:${shortHash(
    payloadItems.map((item) => `${item.id}:${item.priority}`).join('|')
  )}`
  const result = await dispatchPersonalPush(agentId, 'inbox_priority', dedupeKey, {
    kind: 'inbox_priority',
    count: payloadItems.length,
    items: payloadItems,
  }, now).catch(() => ({ delivered: 0, failed: 0, skipped: 0 }))
  const attempted = result.delivered + result.failed
  if (attempted > 0) {
    for (const item of payloadItems) {
      state.notified[item.id] = { priority: item.priority, at: now.toISOString() }
    }
    await saveInboxPushState(ownerId, state)
  }
  return { scanned: items.length, alerted: payloadItems.length, attempted }
}

export async function notifyInboxPriorityPushes(
  now = new Date()
): Promise<InboxPrioritySweepResult> {
  const agents = await db.agent.findMany({
    where: { type: 'personal', status: 'active' },
    select: { id: true },
    take: 200,
  }).catch(() => [] as Array<{ id: string }>) as Array<{ id: string }>
  let scanned = 0
  let alerted = 0
  let attempted = 0
  for (const agent of agents) {
    try {
      const result = await notifyInboxPriorityForAgent(agent.id, now)
      scanned += result.scanned
      alerted += result.alerted
      attempted += result.attempted
    } catch {
      // 单个智能体失败不影响其他智能体
    }
  }
  return { agents: agents.length, scanned, alerted, attempted }
}

/**
 * 分诊完成后按 MoonBit 规则挑出高优先级、可执行的建议并合并推送一条 `triage_result`。
 * 低优先级、归档/合并类建议不会打扰用户。
 */
export async function notifyTriageResultsForAgent(
  agentId: string,
  suggestions: TriagePushSuggestion[],
  now = new Date()
): Promise<{ selected: number; attempted: number }> {
  const empty = { selected: 0, attempted: 0 }
  if (!agentId || suggestions.length === 0) return empty
  const ownerId = await resolveAgentPushOwner(agentId)
  if (!ownerId) return empty
  const subscribed = await hasSubscribedPushChannel(ownerId, 'triage_result').catch(() => false)
  if (!subscribed) return empty
  const normalized = suggestions
    .filter((suggestion) => suggestion && typeof suggestion.itemId === 'string' && suggestion.itemId)
    .map((suggestion) => ({
      id: suggestion.itemId,
      title: typeof suggestion.title === 'string' ? suggestion.title : '',
      priority: typeof suggestion.priority === 'string' ? suggestion.priority : 'medium',
      action: typeof suggestion.actionType === 'string' ? suggestion.actionType : '',
      duplicate: typeof suggestion.duplicateOf === 'string' && suggestion.duplicateOf.trim().length > 0,
    }))
  if (normalized.length === 0) return empty
  const selected = selectTriagePushResultsWithMoonBit(
    normalized.map((item) => ({
      id: item.id,
      priority: item.priority,
      action: item.action,
      duplicate: item.duplicate,
    })),
    PERSONAL_TRIAGE_PUSH_MAX_ITEMS
  )
  if (selected.length === 0) return empty
  const byId = new Map(normalized.map((item) => [item.id, item]))
  const payloadItems = selected.map((entry) => {
    const item = byId.get(entry.id)
    return {
      itemId: entry.id,
      title: (item?.title || '').slice(0, 160),
      priority: item?.priority || 'high',
      actionType: item?.action || '',
      reason: entry.reason,
      score: entry.score,
    }
  })
  const dedupeKey = `triage:${shortHash(
    payloadItems.map((item) => `${item.itemId}:${item.actionType}:${item.priority}`).join('|')
  )}`
  const result = await dispatchPersonalPush(agentId, 'triage_result', dedupeKey, {
    kind: 'triage_result',
    count: payloadItems.length,
    items: payloadItems,
  }, now).catch(() => ({ delivered: 0, failed: 0, skipped: 0 }))
  return { selected: payloadItems.length, attempted: result.delivered + result.failed }
}
