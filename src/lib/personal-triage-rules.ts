import { db } from '@/lib/db'
import {
  INBOX_PRIORITIES,
  INBOX_SOURCES,
  readMetadata,
  type InboxPriority,
  type InboxSource,
} from '@/lib/personal-inbox'

export const TRIAGE_RULES_PREF_KEY = 'personal.triageRules'
export const TRIAGE_RULE_ACTIONS = ['archive', 'snooze'] as const

export interface TriageRule {
  id: string
  enabled: boolean
  source: InboxSource | ''
  priority: InboxPriority | ''
  action: 'archive' | 'snooze'
  snoozeHours: number
}

export interface TriageRulesConfig {
  enabled: boolean
  rules: TriageRule[]
}

export const DEFAULT_TRIAGE_RULES: TriageRulesConfig = {
  enabled: false,
  rules: [],
}

function pick<T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? value as T[number]
    : fallback
}

export function normalizeTriageRules(value: unknown): TriageRulesConfig {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const rawRules = Array.isArray(record.rules) ? record.rules : []
  const rules: TriageRule[] = []
  for (const [index, rawRule] of rawRules.slice(0, 20).entries()) {
    if (!rawRule || typeof rawRule !== 'object') continue
    const item = rawRule as Record<string, unknown>
    const source: InboxSource | '' = typeof item.source === 'string'
      && (INBOX_SOURCES as readonly string[]).includes(item.source)
      ? item.source as InboxSource
      : ''
    const priority: InboxPriority | '' = typeof item.priority === 'string'
      && (INBOX_PRIORITIES as readonly string[]).includes(item.priority)
      ? item.priority as InboxPriority
      : ''
    if (!source && !priority) continue
    const action = pick(item.action, TRIAGE_RULE_ACTIONS, 'snooze')
    rules.push({
      id: typeof item.id === 'string' && item.id.trim()
        ? item.id.trim().slice(0, 64)
        : `rule-${index + 1}`,
      enabled: item.enabled !== false,
      source,
      priority,
      action,
      snoozeHours: Number.isFinite(item.snoozeHours)
        ? Math.min(720, Math.max(1, Math.floor(item.snoozeHours as number)))
        : 24,
    })
  }
  return {
    enabled: record.enabled === true,
    rules,
  }
}

export function parseTriageRules(raw: string | null | undefined): TriageRulesConfig {
  if (!raw) return { ...DEFAULT_TRIAGE_RULES, rules: [] }
  try {
    return normalizeTriageRules(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_TRIAGE_RULES, rules: [] }
  }
}

export async function loadTriageRules(userId: string): Promise<TriageRulesConfig> {
  if (!userId) return { ...DEFAULT_TRIAGE_RULES, rules: [] }
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: TRIAGE_RULES_PREF_KEY } },
    select: { value: true },
  })
  return parseTriageRules(pref?.value)
}

export async function resolveAgentTriageRules(agentId: string): Promise<TriageRulesConfig> {
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { createdBy: true },
  })
  if (!agent?.createdBy) return { ...DEFAULT_TRIAGE_RULES, rules: [] }
  return loadTriageRules(agent.createdBy)
}

export interface ApplyTriageRulesResult {
  scanned: number
  archived: number
  snoozed: number
  skips: number
}

/**
 * 按用户规则处理当前智能体的待处理事件，只执行归档/静音两类低风险动作。
 * 每条事件只命中第一条启用规则，并把规则痕迹写入 metadata.ruleApplied。
 */
export async function applyTriageRules(
  agentId: string,
  now = new Date()
): Promise<ApplyTriageRulesResult> {
  const result: ApplyTriageRulesResult = { scanned: 0, archived: 0, snoozed: 0, skips: 0 }
  const config = await resolveAgentTriageRules(agentId)
  const activeRules = config.enabled
    ? config.rules.filter((rule) => rule.enabled && (rule.source || rule.priority))
    : []
  if (activeRules.length === 0) return result
  const items = await db.personalInboxItem.findMany({
    where: { agentId, status: { in: ['unread', 'reading'] } },
    orderBy: [
      { priority: 'desc' },
      { dueAt: { sort: 'asc', nulls: 'last' } },
      { occurredAt: { sort: 'desc', nulls: 'last' } },
    ],
    take: 200,
  })
  result.scanned = items.length
  for (const item of items) {
    const rule = activeRules.find((candidate) => (
      (!candidate.source || candidate.source === item.source)
      && (!candidate.priority || candidate.priority === item.priority)
    ))
    if (!rule) {
      result.skips += 1
      continue
    }
    const metadata = readMetadata(item.metadata)
    const appliedAt = now.toISOString()
    if (rule.action === 'archive') {
      await db.personalInboxItem.update({
        where: { id: item.id },
        data: {
          status: 'archived',
          snoozedUntil: null,
          metadata: JSON.stringify({
            ...metadata,
            ruleApplied: { ruleId: rule.id, action: rule.action, appliedAt },
          }),
        },
      })
      result.archived += 1
    } else {
      await db.personalInboxItem.update({
        where: { id: item.id },
        data: {
          status: 'snoozed',
          snoozedUntil: new Date(now.getTime() + rule.snoozeHours * 3_600_000),
          metadata: JSON.stringify({
            ...metadata,
            ruleApplied: { ruleId: rule.id, action: rule.action, appliedAt },
          }),
        },
      })
      result.snoozed += 1
    }
  }
  return result
}

export async function applyTriageRulesForAgents(
  now = new Date()
): Promise<{ agents: number; archived: number; snoozed: number }> {
  const agents = await db.agent.findMany({
    where: { type: 'personal', status: 'active' },
    select: { id: true },
    take: 200,
  })
  let archived = 0
  let snoozed = 0
  for (const agent of agents) {
    try {
      const result = await applyTriageRules(agent.id, now)
      archived += result.archived
      snoozed += result.snoozed
    } catch {
      // 单个智能体失败不影响其他智能体
    }
  }
  return { agents: agents.length, archived, snoozed }
}
