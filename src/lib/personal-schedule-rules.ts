import { db } from '@/lib/db'
import { isQuietHours, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'
import { acceptScheduleBlock, buildPersonalSchedule } from '@/lib/personal-schedule'
import { saveScheduleMutes } from '@/lib/personal-schedule-mutes'

export const SCHEDULE_RULES_PREF_KEY = 'personal.scheduleRules'
export const SCHEDULE_RULE_PRIORITIES = ['urgent', 'high', 'medium', 'low'] as const

export type ScheduleRulePriority = (typeof SCHEDULE_RULE_PRIORITIES)[number]

export interface ScheduleRulesConfig {
  enabled: boolean
  autoAccept: boolean
  minPriority: ScheduleRulePriority
  maxPerRun: number
  snoozeLowPriority: boolean
  snoozeHours: number
}

export const DEFAULT_SCHEDULE_RULES: ScheduleRulesConfig = {
  enabled: false,
  autoAccept: false,
  minPriority: 'high',
  maxPerRun: 2,
  snoozeLowPriority: false,
  snoozeHours: 24,
}

const PRIORITY_RANK: Record<ScheduleRulePriority, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
}

export function normalizeScheduleRules(value: unknown): ScheduleRulesConfig {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const minPriority = typeof record.minPriority === 'string'
    && (SCHEDULE_RULE_PRIORITIES as readonly string[]).includes(record.minPriority)
    ? record.minPriority as ScheduleRulePriority
    : DEFAULT_SCHEDULE_RULES.minPriority
  const rawMax = typeof record.maxPerRun === 'number' && Number.isFinite(record.maxPerRun)
    ? Math.round(record.maxPerRun)
    : DEFAULT_SCHEDULE_RULES.maxPerRun
  const rawSnooze = typeof record.snoozeHours === 'number' && Number.isFinite(record.snoozeHours)
    ? Math.round(record.snoozeHours)
    : DEFAULT_SCHEDULE_RULES.snoozeHours
  return {
    enabled: record.enabled === true,
    autoAccept: record.autoAccept === true,
    minPriority,
    maxPerRun: Math.min(10, Math.max(1, rawMax)),
    snoozeLowPriority: record.snoozeLowPriority === true,
    snoozeHours: Math.min(720, Math.max(1, rawSnooze)),
  }
}

export function parseScheduleRules(raw: string | null | undefined): ScheduleRulesConfig {
  if (!raw) return { ...DEFAULT_SCHEDULE_RULES }
  try {
    return normalizeScheduleRules(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_SCHEDULE_RULES }
  }
}

export async function loadScheduleRules(userId: string): Promise<ScheduleRulesConfig> {
  if (!userId) return { ...DEFAULT_SCHEDULE_RULES }
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: SCHEDULE_RULES_PREF_KEY } },
    select: { value: true },
  })
  return parseScheduleRules(pref?.value)
}

export async function resolveAgentScheduleRules(agentId: string): Promise<ScheduleRulesConfig> {
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { createdBy: true },
  })
  if (!agent?.createdBy) return { ...DEFAULT_SCHEDULE_RULES }
  return loadScheduleRules(agent.createdBy)
}

export interface ApplyScheduleRulesResult {
  scanned: number
  accepted: number
  reused: number
  snoozed: number
  skipped: number
  skippedForQuietHours: boolean
}

function emptyResult(): ApplyScheduleRulesResult {
  return {
    scanned: 0,
    accepted: 0,
    reused: 0,
    snoozed: 0,
    skipped: 0,
    skippedForQuietHours: false,
  }
}

const OPEN_TASK_STATUSES = ['pending', 'in_progress']
const SCHEDULE_BLOCK_PATTERN = /\[schedule-block:([^:\]]+):([^:\]]+):/

/**
 * 按用户规则批量处理建议时间块：
 * - 自动接受达到优先级门槛的专注块（每个步骤只保留一个未完成任务，单次最多 maxPerRun 个）；
 * - 把低优先级专注块静音 snoozeHours 小时，期间规划时不再排入。
 * 自动执行会跳过免打扰时段；手动 force 会绕过开关与免打扰，但仍遵循规则内容。
 */
export async function applyScheduleRules(
  agentId: string,
  now = new Date(),
  options: { force?: boolean } = {}
): Promise<ApplyScheduleRulesResult> {
  const result = emptyResult()
  const config = await resolveAgentScheduleRules(agentId)
  if (!config.enabled && !options.force) return result
  if (!options.force) {
    const quietHours = await resolveAgentQuietHours(agentId).catch(() => null)
    if (quietHours && isQuietHours(now, quietHours)) {
      return { ...result, skippedForQuietHours: true }
    }
  }
  const plan = await buildPersonalSchedule(agentId, { now, days: 1, focusMinutes: 50 })
  const focusBlocks = plan.blocks.filter((block) => block.kind === 'focus')
  result.scanned = focusBlocks.length

  const openTasks = await db.task.findMany({
    where: {
      agentId,
      status: { in: OPEN_TASK_STATUSES },
      description: { contains: '[schedule-block:' },
    },
    select: { description: true },
    take: 200,
  }).catch(() => [] as Array<{ description: string }>)
  const openSteps = new Set<string>()
  for (const task of openTasks) {
    const match = SCHEDULE_BLOCK_PATTERN.exec(task.description)
    if (match) openSteps.add(`${match[1]}:${match[2]}`)
  }

  const acceptedKeys = new Set<string>()
  if (config.autoAccept) {
    const threshold = PRIORITY_RANK[config.minPriority]
    const candidates = focusBlocks
      .filter((block) => PRIORITY_RANK[block.priority] >= threshold)
      .filter((block) => !openSteps.has(`${block.goalId}:${block.stepId}`))
      .sort((left, right) => (
        PRIORITY_RANK[right.priority] - PRIORITY_RANK[left.priority]
        || left.startAt.localeCompare(right.startAt)
      ))
      .slice(0, config.maxPerRun)
    for (const block of candidates) {
      const outcome = await acceptScheduleBlock(agentId, {
        goalId: block.goalId,
        stepId: block.stepId,
        startAt: block.startAt,
        endAt: block.endAt,
      })
      if (!outcome.ok) {
        result.skipped += 1
        continue
      }
      acceptedKeys.add(`${block.goalId}:${block.stepId}`)
      if (outcome.reused) result.reused += 1
      else result.accepted += 1
    }
  }

  if (config.snoozeLowPriority) {
    const lowBlocks = focusBlocks.filter((block) => (
      block.priority === 'low'
      && !acceptedKeys.has(`${block.goalId}:${block.stepId}`)
      && !openSteps.has(`${block.goalId}:${block.stepId}`)
    ))
    if (lowBlocks.length > 0) {
      const agent = await db.agent.findUnique({
        where: { id: agentId },
        select: { createdBy: true },
      }).catch(() => null)
      if (agent?.createdBy) {
        const until = new Date(now.getTime() + config.snoozeHours * 3_600_000).toISOString()
        result.snoozed = await saveScheduleMutes(
          agent.createdBy,
          agentId,
          lowBlocks.map((block) => ({
            goalId: block.goalId,
            stepId: block.stepId,
            until,
          })),
          now
        )
      }
    }
  }

  return result
}

export async function applyScheduleRulesForAgents(
  now = new Date()
): Promise<{ agents: number; accepted: number; snoozed: number }> {
  const agents = await db.agent.findMany({
    where: { type: 'personal', status: 'active' },
    select: { id: true },
    take: 200,
  })
  let accepted = 0
  let snoozed = 0
  for (const agent of agents) {
    try {
      const result = await applyScheduleRules(agent.id, now)
      accepted += result.accepted
      snoozed += result.snoozed
    } catch {
      // 单个智能体失败不影响其他智能体
    }
  }
  return { agents: agents.length, accepted, snoozed }
}
