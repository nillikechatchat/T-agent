// ====================================================
// 转化漏斗事件（轻量、无 schema 变更）
//
// 按天按类型聚合计数：Setting key = 'funnel:<YYYY-MM-DD>:<kind>'
// value = { date, kind, count }
// 客户端可上报曝光/点击；结算发起与支付完成由服务端记录。
// 设计为 best-effort：写入失败只告警日志，不影响主流程。
// ====================================================

import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('funnel-events')

export const FUNNEL_KEY_PREFIX = 'funnel:'

export const CLIENT_FUNNEL_KINDS = [
  'upgrade_hint_impression',
  'upgrade_hint_click',
  'plan_viewed',
] as const

export const SERVER_FUNNEL_KINDS = [
  'checkout_started',
  'checkout_completed',
] as const

export type FunnelEventKind =
  | (typeof CLIENT_FUNNEL_KINDS)[number]
  | (typeof SERVER_FUNNEL_KINDS)[number]

export const ALL_FUNNEL_KINDS: FunnelEventKind[] = [
  ...CLIENT_FUNNEL_KINDS,
  ...SERVER_FUNNEL_KINDS,
]

export function isClientFunnelKind(value: unknown): value is (typeof CLIENT_FUNNEL_KINDS)[number] {
  return typeof value === 'string' && (CLIENT_FUNNEL_KINDS as readonly string[]).includes(value)
}

export function funnelDayKey(now: Date): string {
  return now.toISOString().slice(0, 10)
}

export function funnelDayCounterKey(date: string, kind: FunnelEventKind): string {
  return `${FUNNEL_KEY_PREFIX}${date}:${kind}`
}

export interface FunnelDayEvent {
  date: string
  kind: FunnelEventKind
  count: number
}

/** 记录一次漏斗事件（按天聚合，best-effort）。 */
export async function recordFunnelEvent(
  kind: FunnelEventKind,
  options: { now?: Date; increment?: number } = {}
): Promise<boolean> {
  const now = options.now ?? new Date()
  const increment = Math.max(1, Math.trunc(options.increment ?? 1))
  const date = funnelDayKey(now)
  const key = funnelDayCounterKey(date, kind)
  try {
    const row = await db.setting.findUnique({ where: { key } })
    let count = 0
    if (row?.value) {
      try {
        const parsed = JSON.parse(row.value) as { count?: number }
        if (typeof parsed.count === 'number' && Number.isFinite(parsed.count)) {
          count = Math.max(0, Math.trunc(parsed.count))
        }
      } catch {
        count = 0
      }
    }
    const value = JSON.stringify({ date, kind, count: count + increment })
    await db.setting.upsert({
      where: { key },
      create: { key, value, category: 'funnel' },
      update: { value },
    })
    return true
  } catch (error) {
    logger.warn('漏斗事件写入失败', {
      kind,
      error: error instanceof Error ? error.message : String(error),
    })
    return false
  }
}

/** 读取最近 N 天的漏斗事件计数（按 date+kind 聚合）。 */
export async function listFunnelEvents(
  options: { days?: number; now?: Date } = {}
): Promise<FunnelDayEvent[]> {
  const now = options.now ?? new Date()
  const days = Math.min(365, Math.max(1, Math.trunc(options.days ?? 30)))
  const startDate = new Date(now.getTime() - (days - 1) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10)
  const rows = await db.setting.findMany({
    where: { category: 'funnel', key: { startsWith: FUNNEL_KEY_PREFIX } },
  })
  if (!Array.isArray(rows)) return []
  const events: FunnelDayEvent[] = []
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value) as Partial<FunnelDayEvent>
      if (!parsed?.date || !parsed?.kind) continue
      if ((parsed.date as string) < startDate) continue
      if (!ALL_FUNNEL_KINDS.includes(parsed.kind as FunnelEventKind)) continue
      events.push({
        date: parsed.date,
        kind: parsed.kind as FunnelEventKind,
        count: Math.max(0, Math.trunc(Number(parsed.count) || 0)),
      })
    } catch {
      continue
    }
  }
  return events.sort((left, right) => left.date.localeCompare(right.date))
}

export interface FunnelSummary {
  upgradeHintImpressions: number
  upgradeHintClicks: number
  planViewed: number
  checkoutStarted: number
  checkoutCompleted: number
  clickThroughRate: number
  checkoutStartRate: number
  checkoutCompletionRate: number
}

export function summarizeFunnel(events: FunnelDayEvent[]): FunnelSummary {
  const totals = new Map<FunnelEventKind, number>()
  for (const event of events) {
    if (event.date === '') continue
    totals.set(event.kind, (totals.get(event.kind) ?? 0) + event.count)
  }
  const impressions = totals.get('upgrade_hint_impression') ?? 0
  const clicks = totals.get('upgrade_hint_click') ?? 0
  const planViewed = totals.get('plan_viewed') ?? 0
  const started = totals.get('checkout_started') ?? 0
  const completed = totals.get('checkout_completed') ?? 0
  const pct = (numerator: number, denominator: number) =>
    denominator > 0 ? Number((numerator / denominator).toFixed(4)) : 0
  return {
    upgradeHintImpressions: impressions,
    upgradeHintClicks: clicks,
    planViewed,
    checkoutStarted: started,
    checkoutCompleted: completed,
    clickThroughRate: pct(clicks, impressions),
    checkoutStartRate: pct(started, Math.max(clicks, planViewed)),
    checkoutCompletionRate: pct(completed, started),
  }
}
