// ====================================================
// 套餐与账单（面向商业化部署的轻量计费层）
//
// 套餐通过环境变量配置，无需改 schema：
//   BILLING_PLANS  JSON 数组，例如：
//     [{"id":"free","name":"免费版","dailyTokenLimit":200000,"dailyCostLimit":0,"monthlyTokenLimit":0},
//      {"id":"pro","name":"专业版","dailyTokenLimit":0,"dailyCostLimit":0,"monthlyTokenLimit":50000000}]
//   用户套餐存在 UserPreference（key = 'billing.plan'），未设置时使用 BILLING_DEFAULT_PLAN
//   或第一个套餐；完全没有配置套餐时回退到内置「体验版」套餐（200K tokens/日）。
//
// 账单按自然月聚合 AgentRun，导出 CSV 供财务/对账使用。
// ====================================================

import { db } from '@/lib/db'
import { getUsageQuotaConfig, type UsageQuotaConfig } from '@/lib/usage-quota'
import { getStarterPreviewPlan } from '@/lib/public-pricing'

export const BILLING_PLAN_PREF_KEY = 'billing.plan'

export interface BillingPlan {
  id: string
  name: string
  dailyTokenLimit: number
  dailyCostLimit: number
  monthlyTokenLimit: number
  priceCny?: number
  stripePriceId?: string
  stripePurchasable?: boolean
  alipayPurchasable?: boolean
  wechatPurchasable?: boolean
  alipayAmount?: number
  trialDays?: number
}

export interface BillingSummary {
  plan: BillingPlan | null
  userId: string
  month: string
  runs: number
  inputTokens: number
  outputTokens: number
  totalTokens: number
  cost: number
  daily: Array<{ date: string; runs: number; tokens: number; cost: number }>
  generatedAt: string
}

function toNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(parsed) || parsed < 0) return fallback
  return parsed
}

function normalizePlan(raw: unknown): BillingPlan | null {
  if (!raw || typeof raw !== 'object') return null
  const record = raw as Record<string, unknown>
  const id = typeof record.id === 'string' ? record.id.trim() : ''
  if (!id) return null
  return {
    id,
    name: typeof record.name === 'string' && record.name.trim() ? record.name.trim() : id,
    dailyTokenLimit: toNumber(record.dailyTokenLimit),
    dailyCostLimit: toNumber(record.dailyCostLimit),
    monthlyTokenLimit: toNumber(record.monthlyTokenLimit),
    priceCny: toNumber(record.priceCny),
    stripePriceId: typeof record.stripePriceId === 'string' ? record.stripePriceId : undefined,
    stripePurchasable: typeof record.stripePurchasable === 'boolean' ? record.stripePurchasable : undefined,
    alipayPurchasable: typeof record.alipayPurchasable === 'boolean' ? record.alipayPurchasable : undefined,
    wechatPurchasable: typeof record.wechatPurchasable === 'boolean' ? record.wechatPurchasable : undefined,
    alipayAmount: toNumber(record.alipayAmount),
    trialDays: toNumber(record.trialDays),
  }
}

export function getBillingPlans(env: NodeJS.ProcessEnv = process.env): BillingPlan[] {
  const raw = env.BILLING_PLANS
  if (!raw) return [getStarterPreviewPlan(env)]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return [getStarterPreviewPlan(env)]
    const plans = parsed.map(normalizePlan).filter((plan): plan is BillingPlan => plan !== null)
    return plans.length > 0 ? plans : [getStarterPreviewPlan(env)]
  } catch {
    return [getStarterPreviewPlan(env)]
  }
}

export function getDefaultBillingPlan(env: NodeJS.ProcessEnv = process.env): BillingPlan | null {
  const plans = getBillingPlans(env)
  if (plans.length === 0) return null
  const wanted = env.BILLING_DEFAULT_PLAN
  if (wanted) {
    const match = plans.find((plan) => plan.id === wanted)
    if (match) return match
  }
  return plans[0]
}

export function resolveBillingPlan(
  planId: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env
): BillingPlan | null {
  const plans = getBillingPlans(env)
  if (plans.length === 0) return null
  if (planId) {
    const match = plans.find((plan) => plan.id === planId)
    if (match) return match
  }
  return getDefaultBillingPlan(env)
}

/**
 * 把套餐限制转换为每日配额配置；套餐未配置时回退到全局环境变量。
 */
export function resolveQuotaConfigForPlan(
  plan: BillingPlan | null,
  env: NodeJS.ProcessEnv = process.env
): UsageQuotaConfig {
  if (!plan) return getUsageQuotaConfig(env)
  const base = getUsageQuotaConfig(env)
  return {
    dailyTokenLimit: plan.dailyTokenLimit,
    dailyCostLimit: plan.dailyCostLimit,
    tzOffsetMinutes: base.tzOffsetMinutes,
  }
}

export async function getUserPlan(
  userId: string,
  env: NodeJS.ProcessEnv = process.env
): Promise<BillingPlan | null> {
  const plans = getBillingPlans(env)
  if (plans.length === 0) return null
  const pref = await db.userPreference.findUnique({
    where: { userId_key: { userId, key: BILLING_PLAN_PREF_KEY } },
  })
  let planId: string | null = null
  if (pref?.value) {
    try {
      const parsed = JSON.parse(pref.value)
      if (typeof parsed === 'string') planId = parsed
    } catch {
      planId = pref.value
    }
  }
  return resolveBillingPlan(planId, env)
}

export async function setUserPlan(userId: string, planId: string): Promise<void> {
  await db.userPreference.upsert({
    where: { userId_key: { userId, key: BILLING_PLAN_PREF_KEY } },
    create: { userId, key: BILLING_PLAN_PREF_KEY, value: JSON.stringify(planId) },
    update: { value: JSON.stringify(planId) },
  })
}

function monthBounds(month: string): { start: Date; end: Date } | null {
  if (!/^\d{4}-\d{2}$/.test(month)) return null
  const [year, mon] = month.split('-').map(Number)
  if (mon < 1 || mon > 12) return null
  const start = new Date(Date.UTC(year, mon - 1, 1))
  const end = new Date(Date.UTC(year, mon, 1))
  return { start, end }
}

export function formatMonth(date: Date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${year}-${month}`
}

export async function getBillingSummary(
  userId: string,
  month: string = formatMonth(),
  env: NodeJS.ProcessEnv = process.env
): Promise<BillingSummary | null> {
  const bounds = monthBounds(month)
  if (!bounds) return null

  const plan = await getUserPlan(userId, env)
  const runs = await db.agentRun.findMany({
    where: {
      createdAt: { gte: bounds.start, lt: bounds.end },
      agent: { createdBy: userId },
    },
    select: { inputTokens: true, outputTokens: true, cost: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  })

  let inputTokens = 0
  let outputTokens = 0
  let cost = 0
  const dailyMap = new Map<string, { runs: number; tokens: number; cost: number }>()
  for (const run of runs) {
    inputTokens += run.inputTokens
    outputTokens += run.outputTokens
    cost += run.cost
    const date = run.createdAt.toISOString().slice(0, 10)
    const entry = dailyMap.get(date) ?? { runs: 0, tokens: 0, cost: 0 }
    entry.runs += 1
    entry.tokens += run.inputTokens + run.outputTokens
    entry.cost += run.cost
    dailyMap.set(date, entry)
  }

  const daily = Array.from(dailyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, entry]) => ({ date, ...entry }))

  return {
    plan,
    userId,
    month,
    runs: runs.length,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    cost,
    daily,
    generatedAt: new Date().toISOString(),
  }
}

function csvCell(value: string | number): string {
  const text = String(value)
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`
  return text
}

export function billingSummaryToCsv(summary: BillingSummary): string {
  const lines = [
    ['date', 'runs', 'tokens', 'cost_cny'].join(','),
    ...summary.daily.map((row) =>
      [row.date, row.runs, row.tokens, row.cost.toFixed(4)].map(csvCell).join(',')
    ),
    ['total', summary.runs, summary.totalTokens, summary.cost.toFixed(4)].map(csvCell).join(','),
  ]
  return lines.join('\n')
}
