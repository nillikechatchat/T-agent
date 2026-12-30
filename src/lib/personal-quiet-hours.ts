import { db } from '@/lib/db'

export const QUIET_HOURS_PREF_KEY = 'personal.quietHours'

export interface QuietHoursConfig {
  enabled: boolean
  start: string
  end: string
  timezone: string
}

export const DEFAULT_QUIET_HOURS: QuietHoursConfig = {
  enabled: false,
  start: '22:00',
  end: '07:00',
  timezone: '',
}

function isValidClock(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function normalizeQuietHours(value: unknown): QuietHoursConfig {
  const record = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const start = typeof record.start === 'string' && isValidClock(record.start) ? record.start : DEFAULT_QUIET_HOURS.start
  const end = typeof record.end === 'string' && isValidClock(record.end) ? record.end : DEFAULT_QUIET_HOURS.end
  const timezone = typeof record.timezone === 'string' ? record.timezone.slice(0, 64) : ''
  return { enabled: record.enabled === true, start, end, timezone }
}

export function parseQuietHours(raw: string | null | undefined): QuietHoursConfig {
  if (!raw) return { ...DEFAULT_QUIET_HOURS }
  try {
    return normalizeQuietHours(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_QUIET_HOURS }
  }
}

function minutesOfDay(clock: string): number {
  const [hour, minute] = clock.split(':').map(Number)
  return hour * 60 + minute
}

/**
 * 判断给定时刻是否处于免打扰区间。支持跨夜区间（例如 22:00–07:00）。
 */
export function isQuietHours(now: Date, config: QuietHoursConfig): boolean {
  if (!config.enabled) return false
  const current = now.getHours() * 60 + now.getMinutes()
  const start = minutesOfDay(config.start)
  const end = minutesOfDay(config.end)
  if (start === end) return false
  if (start < end) return current >= start && current < end
  return current >= start || current < end
}

/**
 * 返回免打扰结束后的第一个整点，用于展示与调度器重试判断。
 */
export function quietHoursResumeAt(now: Date, config: QuietHoursConfig): Date {
  const end = minutesOfDay(config.end)
  const resume = new Date(now)
  resume.setHours(Math.floor(end / 60), end % 60, 0, 0)
  if (resume.getTime() <= now.getTime()) resume.setDate(resume.getDate() + 1)
  return resume
}

export async function loadQuietHours(userId: string): Promise<QuietHoursConfig> {
  if (!userId) return { ...DEFAULT_QUIET_HOURS }
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: QUIET_HOURS_PREF_KEY } },
    select: { value: true },
  })
  return parseQuietHours(pref?.value)
}

export async function resolveAgentQuietHours(agentId: string): Promise<QuietHoursConfig> {
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { createdBy: true },
  })
  if (!agent?.createdBy) return { ...DEFAULT_QUIET_HOURS }
  return loadQuietHours(agent.createdBy)
}
