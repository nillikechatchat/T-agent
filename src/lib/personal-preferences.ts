import { db } from '@/lib/db'
import {
  ACTION_STATES_PREF_KEY,
  normalizeActionStatesPayload,
  parseActionStates,
  type PersonalActionState,
} from '@/lib/personal-action-states'
import {
  normalizeDailyPlanConfig,
  parseDailyPlanConfig,
  DAILY_PLAN_PREF_KEY,
} from '@/lib/personal-daily-plan-prefs'
import {
  normalizeQuietHours,
  parseQuietHours,
  QUIET_HOURS_PREF_KEY,
} from '@/lib/personal-quiet-hours'
import { parseScheduleMutes, SCHEDULE_MUTES_PREF_KEY, type ScheduleMute } from '@/lib/personal-schedule-mutes'
import { normalizeScheduleRules, parseScheduleRules, SCHEDULE_RULES_PREF_KEY } from '@/lib/personal-schedule-rules'
import { normalizeTriageRules, parseTriageRules, TRIAGE_RULES_PREF_KEY } from '@/lib/personal-triage-rules'

export const PERSONAL_PREFERENCES_VERSION = 1

export const PERSONAL_PREFERENCE_KEYS = [
  QUIET_HOURS_PREF_KEY,
  TRIAGE_RULES_PREF_KEY,
  DAILY_PLAN_PREF_KEY,
  SCHEDULE_RULES_PREF_KEY,
  SCHEDULE_MUTES_PREF_KEY,
  ACTION_STATES_PREF_KEY,
] as const

export type PersonalPreferenceKey = (typeof PERSONAL_PREFERENCE_KEYS)[number]

export interface PersonalPreferencesExport {
  version: number
  exportedAt: string
  preferences: {
    quietHours: ReturnType<typeof normalizeQuietHours>
    triageRules: ReturnType<typeof normalizeTriageRules>
    dailyPlan: ReturnType<typeof normalizeDailyPlanConfig>
    scheduleRules: ReturnType<typeof normalizeScheduleRules>
    scheduleMutes: Array<{ agentId: string; goalId: string; stepId: string; until: string }>
    actionStates: PersonalActionState[]
  }
}

export interface NormalizedPreferencesPayload {
  quietHours?: ReturnType<typeof normalizeQuietHours>
  triageRules?: ReturnType<typeof normalizeTriageRules>
  dailyPlan?: ReturnType<typeof normalizeDailyPlanConfig>
  scheduleRules?: ReturnType<typeof normalizeScheduleRules>
  scheduleMutes?: ScheduleMute[]
  actionStates?: PersonalActionState[]
}

/**
 * 校验导入载荷：只接受已知字段，未知字段直接忽略；
 * 每个字段都经过与运行时一致的归一化，坏值回退为安全默认而不是报错。
 * 返回 null 表示载荷根本不是对象。
 */
export function normalizePersonalPreferencesPayload(
  value: unknown,
  now = new Date()
): NormalizedPreferencesPayload | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const result: NormalizedPreferencesPayload = {}
  if ('quietHours' in record) result.quietHours = normalizeQuietHours(record.quietHours)
  if ('triageRules' in record) result.triageRules = normalizeTriageRules(record.triageRules)
  if ('dailyPlan' in record) result.dailyPlan = normalizeDailyPlanConfig(record.dailyPlan)
  if ('scheduleRules' in record) result.scheduleRules = normalizeScheduleRules(record.scheduleRules)
  if ('scheduleMutes' in record) {
    result.scheduleMutes = parseScheduleMutes(JSON.stringify(record.scheduleMutes))
  }
  if ('actionStates' in record) {
    result.actionStates = normalizeActionStatesPayload(record.actionStates, now)
  }
  return result
}

function readStoredValue(rows: Array<{ key: string; value: string }>, key: string): string | null {
  return rows.find((row) => row.key === key)?.value ?? null
}

export async function exportPersonalPreferences(userId: string, now = new Date()): Promise<PersonalPreferencesExport> {
  const rows = userId
    ? await db.userPreference.findMany({
        where: { userId, key: { in: [...PERSONAL_PREFERENCE_KEYS] } },
        select: { key: true, value: true },
      })
    : []
  return {
    version: PERSONAL_PREFERENCES_VERSION,
    exportedAt: now.toISOString(),
    preferences: {
      quietHours: parseQuietHours(readStoredValue(rows, QUIET_HOURS_PREF_KEY)),
      triageRules: parseTriageRules(readStoredValue(rows, TRIAGE_RULES_PREF_KEY)),
      dailyPlan: parseDailyPlanConfig(readStoredValue(rows, DAILY_PLAN_PREF_KEY)),
      scheduleRules: parseScheduleRules(readStoredValue(rows, SCHEDULE_RULES_PREF_KEY)),
      scheduleMutes: parseScheduleMutes(readStoredValue(rows, SCHEDULE_MUTES_PREF_KEY)),
      actionStates: normalizeActionStatesPayload(
        parseActionStates(readStoredValue(rows, ACTION_STATES_PREF_KEY)),
        now
      ),
    },
  }
}

export interface ImportPersonalPreferencesResult {
  imported: string[]
  skipped: string[]
}

/**
 * 只导入用户确实拥有权限的智能体上的静音条目；
 * 导入采用覆盖写入（upsert），不会删除用户没有提供的其他键。
 */
export async function importPersonalPreferences(
  userId: string,
  payload: NormalizedPreferencesPayload,
  now = new Date()
): Promise<ImportPersonalPreferencesResult> {
  const imported: string[] = []
  const skipped: string[] = []

  async function write(key: PersonalPreferenceKey, value: unknown) {
    await db.userPreference.upsert({
      where: { userId_key: { userId, key } },
      create: { userId, key, value: JSON.stringify(value) },
      update: { value: JSON.stringify(value) },
    })
    imported.push(key)
  }

  if (payload.quietHours) {
    await write(QUIET_HOURS_PREF_KEY, payload.quietHours)
  }
  if (payload.triageRules) {
    await write(TRIAGE_RULES_PREF_KEY, payload.triageRules)
  }
  if (payload.dailyPlan) {
    await write(DAILY_PLAN_PREF_KEY, payload.dailyPlan)
  }
  if (payload.scheduleRules) {
    await write(SCHEDULE_RULES_PREF_KEY, payload.scheduleRules)
  }
  if (payload.scheduleMutes) {
    const candidates = payload.scheduleMutes
    if (candidates.length === 0) {
      await write(SCHEDULE_MUTES_PREF_KEY, [])
    } else {
      const ownedAgents = await db.agent.findMany({
        where: { id: { in: Array.from(new Set(candidates.map((mute) => mute.agentId))) }, createdBy: userId },
        select: { id: true },
      }).catch(() => [] as Array<{ id: string }>)
      const ownedIds = new Set(ownedAgents.map((agent) => agent.id))
      const accepted = candidates.filter((mute) => ownedIds.has(mute.agentId))
      skipped.push(...candidates.filter((mute) => !ownedIds.has(mute.agentId)).map((mute) => mute.agentId))
      const active = accepted.filter((mute) => new Date(mute.until).getTime() > now.getTime())
      await write(SCHEDULE_MUTES_PREF_KEY, active)
    }
  }
  if (payload.actionStates) {
    const candidates = payload.actionStates
    if (candidates.length === 0) {
      await write(ACTION_STATES_PREF_KEY, [])
    } else {
      const ownedAgents = await db.agent.findMany({
        where: { id: { in: Array.from(new Set(candidates.map((state) => state.agentId))) }, createdBy: userId },
        select: { id: true },
      }).catch(() => [] as Array<{ id: string }>)
      const ownedIds = new Set(ownedAgents.map((agent) => agent.id))
      const accepted = candidates.filter((state) => ownedIds.has(state.agentId))
      skipped.push(...candidates.filter((state) => !ownedIds.has(state.agentId)).map((state) => state.agentId))
      await write(ACTION_STATES_PREF_KEY, normalizeActionStatesPayload(accepted, now))
    }
  }
  return { imported, skipped: Array.from(new Set(skipped)) }
}
