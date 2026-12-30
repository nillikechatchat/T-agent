import { db } from '@/lib/db'

export const SCHEDULE_MUTES_PREF_KEY = 'personal.scheduleMutes'

export interface ScheduleMute {
  agentId: string
  goalId: string
  stepId: string
  until: string
}

export function parseScheduleMutes(raw: string | null | undefined): ScheduleMute[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const mutes: ScheduleMute[] = []
    for (const entry of parsed.slice(0, 200)) {
      if (!entry || typeof entry !== 'object') continue
      const record = entry as Record<string, unknown>
      const agentId = typeof record.agentId === 'string' ? record.agentId : ''
      const goalId = typeof record.goalId === 'string' ? record.goalId : ''
      const stepId = typeof record.stepId === 'string' ? record.stepId : ''
      const until = typeof record.until === 'string' ? record.until : ''
      if (!agentId || !goalId || !stepId || !until) continue
      if (!Number.isFinite(new Date(until).getTime())) continue
      mutes.push({ agentId, goalId, stepId, until })
    }
    return mutes
  } catch {
    return []
  }
}

export async function resolveActiveScheduleMutes(
  agentId: string,
  now = new Date()
): Promise<ScheduleMute[]> {
  try {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { createdBy: true },
    })
    if (!agent?.createdBy) return []
    return listScheduleMutes(agent.createdBy, agentId, now)
  } catch {
    return []
  }
}

export async function listScheduleMutes(
  userId: string,
  agentId: string,
  now = new Date()
): Promise<ScheduleMute[]> {
  if (!userId) return []
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: SCHEDULE_MUTES_PREF_KEY } },
    select: { value: true },
  })
  return parseScheduleMutes(pref?.value).filter((mute) => (
    mute.agentId === agentId && new Date(mute.until).getTime() > now.getTime()
  ))
}

/**
 * 为当前智能体写入/更新静音条目，返回本次新增或延长的条目数量。
 * 其他智能体与已过期的静音会被保留或清理，最多保存 200 条。
 */
export async function saveScheduleMutes(
  userId: string,
  agentId: string,
  entries: Array<{ goalId: string; stepId: string; until: string }>,
  now = new Date()
): Promise<number> {
  if (!userId || entries.length === 0) return 0
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: SCHEDULE_MUTES_PREF_KEY } },
    select: { value: true },
  })
  const existing = parseScheduleMutes(pref?.value).filter((mute) => (
    new Date(mute.until).getTime() > now.getTime()
    && !(mute.agentId === agentId && entries.some((entry) => (
      entry.goalId === mute.goalId && entry.stepId === mute.stepId
    )))
  ))
  const incoming: ScheduleMute[] = entries.map((entry) => ({
    agentId,
    goalId: entry.goalId,
    stepId: entry.stepId,
    until: entry.until,
  }))
  const next = [...existing, ...incoming].slice(-200)
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: SCHEDULE_MUTES_PREF_KEY } },
    create: { userId, key: SCHEDULE_MUTES_PREF_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  })
  return incoming.length
}

/**
 * 移除当前智能体某个目标步骤的静音条目；只处理该步骤，其他条目保持不变。
 * 返回是否真的删除了条目。
 */
export async function removeScheduleMute(
  userId: string,
  agentId: string,
  input: { goalId: string; stepId: string }
): Promise<boolean> {
  if (!userId || !input.goalId || !input.stepId) return false
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: SCHEDULE_MUTES_PREF_KEY } },
    select: { value: true },
  })
  const existing = parseScheduleMutes(pref?.value)
  const next = existing.filter((mute) => !(
    mute.agentId === agentId && mute.goalId === input.goalId && mute.stepId === input.stepId
  ))
  if (next.length === existing.length) return false
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: SCHEDULE_MUTES_PREF_KEY } },
    create: { userId, key: SCHEDULE_MUTES_PREF_KEY, value: JSON.stringify(next) },
    update: { value: JSON.stringify(next) },
  })
  return true
}
