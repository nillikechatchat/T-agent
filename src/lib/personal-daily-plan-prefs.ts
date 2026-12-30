import { db } from '@/lib/db'

export const DAILY_PLAN_PREF_KEY = 'personal.dailyPlan'

export type DailyPlanDensity = 'concise' | 'standard' | 'detailed'

export interface DailyPlanConfig {
  enabled: boolean
  start: string
  end: string
  focusMinutes: number
  density: DailyPlanDensity
}

export const DEFAULT_DAILY_PLAN_CONFIG: DailyPlanConfig = {
  enabled: true,
  start: '07:30',
  end: '11:00',
  focusMinutes: 50,
  density: 'standard',
}

const DENSITIES: DailyPlanDensity[] = ['concise', 'standard', 'detailed']
const DENSITY_LADDER: DailyPlanDensity[] = ['concise', 'standard', 'detailed']

function isValidClock(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function clockToMinutes(clock: string): number {
  const [hour, minute] = clock.split(':').map(Number)
  return hour * 60 + minute
}

export function normalizeDailyPlanConfig(value: unknown): DailyPlanConfig {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  let start = typeof record.start === 'string' && isValidClock(record.start)
    ? record.start
    : DEFAULT_DAILY_PLAN_CONFIG.start
  let end = typeof record.end === 'string' && isValidClock(record.end)
    ? record.end
    : DEFAULT_DAILY_PLAN_CONFIG.end
  if (clockToMinutes(start) >= clockToMinutes(end)) {
    start = DEFAULT_DAILY_PLAN_CONFIG.start
    end = DEFAULT_DAILY_PLAN_CONFIG.end
  }
  const rawFocus = typeof record.focusMinutes === 'number' && Number.isFinite(record.focusMinutes)
    ? Math.round(record.focusMinutes)
    : DEFAULT_DAILY_PLAN_CONFIG.focusMinutes
  const focusMinutes = Math.min(90, Math.max(20, rawFocus))
  const density = DENSITIES.includes(record.density as DailyPlanDensity)
    ? record.density as DailyPlanDensity
    : DEFAULT_DAILY_PLAN_CONFIG.density
  return {
    enabled: record.enabled !== false,
    start,
    end,
    focusMinutes,
    density,
  }
}

export function parseDailyPlanConfig(raw: string | null | undefined): DailyPlanConfig {
  if (!raw) return { ...DEFAULT_DAILY_PLAN_CONFIG }
  try {
    return normalizeDailyPlanConfig(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_DAILY_PLAN_CONFIG }
  }
}

export async function loadDailyPlanConfig(userId: string): Promise<DailyPlanConfig> {
  if (!userId) return { ...DEFAULT_DAILY_PLAN_CONFIG }
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: DAILY_PLAN_PREF_KEY } },
    select: { value: true },
  })
  return parseDailyPlanConfig(pref?.value)
}

export async function saveDailyPlanConfig(
  userId: string,
  config: DailyPlanConfig
): Promise<DailyPlanConfig> {
  const normalized = normalizeDailyPlanConfig(config)
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: DAILY_PLAN_PREF_KEY } },
    create: { userId, key: DAILY_PLAN_PREF_KEY, value: JSON.stringify(normalized) },
    update: { value: JSON.stringify(normalized) },
  })
  return normalized
}

export async function resolveAgentDailyPlanConfig(agentId: string): Promise<DailyPlanConfig> {
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { createdBy: true },
  })
  if (!agent?.createdBy) return { ...DEFAULT_DAILY_PLAN_CONFIG }
  return loadDailyPlanConfig(agent.createdBy)
}

export type DailyPlanFeedbackSignal = 'done' | 'skip'

export interface DailyPlanAdaptation {
  density: DailyPlanDensity
  focusMinutes: number
  applied: boolean
  doneCount: number
  skipCount: number
  reason: 'skip_streak' | 'done_streak' | 'balanced'
}

/**
 * 根据最近 5 次反馈自适应调整下一次投递的密度与专注时长。
 * 跳过多于完成时降一档，完成多于跳过时升一档；变化限制在配置允许的范围内。
 * 输入按时间从新到旧排列，只影响本次投递，不改写用户偏好。
 */
export function adaptDailyPlanConfig(
  base: DailyPlanConfig,
  recentActions: DailyPlanFeedbackSignal[]
): DailyPlanAdaptation {
  const window = recentActions.slice(0, 5)
  const doneCount = window.filter((action) => action === 'done').length
  const skipCount = window.filter((action) => action === 'skip').length
  const currentIndex = DENSITY_LADDER.indexOf(base.density)
  if (skipCount >= 2 && skipCount > doneCount) {
    return {
      density: DENSITY_LADDER[Math.max(0, currentIndex - 1)],
      focusMinutes: Math.max(20, base.focusMinutes - 10),
      applied: true,
      doneCount,
      skipCount,
      reason: 'skip_streak',
    }
  }
  if (doneCount >= 2 && doneCount > skipCount) {
    return {
      density: DENSITY_LADDER[Math.min(DENSITY_LADDER.length - 1, currentIndex + 1)],
      focusMinutes: Math.min(90, base.focusMinutes + 10),
      applied: true,
      doneCount,
      skipCount,
      reason: 'done_streak',
    }
  }
  return {
    density: base.density,
    focusMinutes: base.focusMinutes,
    applied: false,
    doneCount,
    skipCount,
    reason: 'balanced',
  }
}
