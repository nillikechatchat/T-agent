import { db } from '@/lib/db'

export const ACTION_STATES_PREF_KEY = 'personal.actionStates'
export const ACTION_STATES_LIMIT = 200
export const MAX_SNOOZE_HOURS = 168
export const DEFAULT_SNOOZE_HOURS = 24

export interface PersonalActionState {
  agentId: string
  key: string
  snoozedUntil: string
  updatedAt: string
}

function parseActionStateRecord(item: unknown): PersonalActionState | null {
  if (!item || typeof item !== 'object') return null
  const record = item as Record<string, unknown>
  const agentId = typeof record.agentId === 'string' ? record.agentId : ''
  const key = typeof record.key === 'string' ? record.key : ''
  const snoozedUntil = typeof record.snoozedUntil === 'string'
    && Number.isFinite(new Date(record.snoozedUntil).getTime())
    ? record.snoozedUntil
    : ''
  const updatedAt = typeof record.updatedAt === 'string'
    && Number.isFinite(new Date(record.updatedAt).getTime())
    ? record.updatedAt
    : ''
  if (!agentId || !key || !snoozedUntil) return null
  return { agentId, key, snoozedUntil, updatedAt }
}

export function parseActionStates(raw: string | null | undefined): PersonalActionState[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const states: PersonalActionState[] = []
    for (const item of parsed.slice(-ACTION_STATES_LIMIT)) {
      const state = parseActionStateRecord(item)
      if (state) states.push(state)
    }
    return states
  } catch {
    return []
  }
}

/**
 * 归一化导入的延后状态：过滤坏条目、过期条目与重复键，最多保留最近 200 条。
 */
export function normalizeActionStatesPayload(
  value: unknown,
  now = new Date()
): PersonalActionState[] {
  if (!Array.isArray(value)) return []
  const states: PersonalActionState[] = []
  for (const item of value) {
    const state = parseActionStateRecord(item)
    if (state) states.push(state)
  }
  return pruneStates(states, now)
}

function pruneStates(states: PersonalActionState[], now: Date): PersonalActionState[] {
  const latestByKey = new Map<string, PersonalActionState>()
  for (const state of states) {
    if (new Date(state.snoozedUntil).getTime() <= now.getTime()) continue
    latestByKey.set(`${state.agentId}\u0000${state.key}`, state)
  }
  return Array.from(latestByKey.values()).slice(-ACTION_STATES_LIMIT)
}

async function readStates(userId: string): Promise<PersonalActionState[]> {
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: ACTION_STATES_PREF_KEY } },
    select: { value: true },
  })
  return parseActionStates(pref?.value)
}

async function writeStates(userId: string, states: PersonalActionState[]): Promise<void> {
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: ACTION_STATES_PREF_KEY } },
    create: { userId, key: ACTION_STATES_PREF_KEY, value: JSON.stringify(states) },
    update: { value: JSON.stringify(states) },
  })
}

export async function listActiveActionStates(
  userId: string,
  agentId: string,
  now = new Date()
): Promise<PersonalActionState[]> {
  if (!userId || !agentId) return []
  const states = await readStates(userId)
  return pruneStates(states, now).filter((state) => state.agentId === agentId)
}

export async function snoozePersonalAction(
  userId: string,
  agentId: string,
  key: string,
  hours = DEFAULT_SNOOZE_HOURS,
  now = new Date()
): Promise<{ key: string; snoozedUntil: string } | null> {
  if (!userId || !agentId || !key) return null
  const clampedHours = Math.min(MAX_SNOOZE_HOURS, Math.max(1, Math.floor(hours)))
  const snoozedUntil = new Date(now.getTime() + clampedHours * 3_600_000).toISOString()
  const existing = pruneStates(await readStates(userId), now)
    .filter((state) => !(state.agentId === agentId && state.key === key))
  const next = [
    ...existing,
    { agentId, key, snoozedUntil, updatedAt: now.toISOString() },
  ].slice(-ACTION_STATES_LIMIT)
  await writeStates(userId, next)
  return { key, snoozedUntil }
}

export async function clearPersonalActionSnooze(
  userId: string,
  agentId: string,
  key: string,
  now = new Date()
): Promise<boolean> {
  if (!userId || !agentId || !key) return false
  const current = pruneStates(await readStates(userId), now)
  const next = current.filter((state) => !(state.agentId === agentId && state.key === key))
  if (next.length === current.length) return false
  await writeStates(userId, next)
  return true
}
