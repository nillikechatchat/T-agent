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

export async function resolveAgentDailyPlanConfig(agentId: string): Promise<DailyPlanConfig> {
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { createdBy: true },
  })
  if (!agent?.createdBy) return { ...DEFAULT_DAILY_PLAN_CONFIG }
  return loadDailyPlanConfig(agent.createdBy)
}
