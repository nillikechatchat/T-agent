// ====================================================
// 经营指标（管理员）：付费转化漏斗、MRR、收入趋势、优惠码效果
// 纯计算函数与数据聚合分离，便于确定性回放与单测。
// ====================================================

import { db } from '@/lib/db'
import { getBillingPlans, type BillingPlan } from '@/lib/billing'
import {
  listPaymentRecords,
  listSubscriptionRecords,
  type PaymentRecord,
  type SubscriptionRecord,
} from '@/lib/payments'
import { listFunnelEvents, summarizeFunnel, type FunnelDayEvent, type FunnelSummary } from '@/lib/funnel-events'

export interface UserRecordLite {
  id: string
  createdAt: Date
  username?: string
}

export interface PromoRedemptionLite {
  code: string
  userId: string
  redeemedAt: string
}

export interface BusinessMetricsInput {
  users: UserRecordLite[]
  subscriptions: SubscriptionRecord[]
  payments: PaymentRecord[]
  promoCodes: Array<{ code: string; usedCount: number; maxUses: number; disabled?: boolean }>
  promoRedemptions: PromoRedemptionLite[]
  funnelEvents: FunnelDayEvent[]
  trialStartedCount: number
  plans: BillingPlan[]
  now: Date
  windowDays: number
}

export interface BusinessMetrics {
  generatedAt: string
  windowDays: number
  users: {
    total: number
    newInWindow: number
    paying: number
    conversionRate: number
  }
  subscriptions: {
    active: number
    trialing: number
    pastDue: number
    canceledInWindow: number
  }
  revenue: {
    windowCny: number
    paidOrdersInWindow: number
    refundedInWindowCny: number
    arpuCny: number
    arppuCny: number
  }
  mrrCny: number
  arrCny: number
  atRiskMrrCny: number
  atRiskSubscriptions: Array<{
    userId: string
    username: string
    planId: string
    planName: string
    status: string
    mrrCny: number
    currentPeriodEnd: string | null
  }>
  trial: {
    started: number
    converted: number
    conversionRate: number
  }
  promos: {
    codes: number
    activeCodes: number
    redemptions: number
    redemptionRate: number
  }
  funnel: FunnelSummary
  planBreakdown: Array<{
    planId: string
    name: string
    subscribers: number
    mrrCny: number
  }>
  dailyRevenue: Array<{ date: string; amountCny: number; orders: number }>
}

function round2(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2))
}

function round4(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(4))
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

export function computeBusinessMetrics(input: BusinessMetricsInput): BusinessMetrics {
  const windowDays = Math.min(365, Math.max(1, Math.trunc(input.windowDays)))
  const windowStart = new Date(input.now.getTime() - windowDays * 24 * 60 * 60 * 1000)
  const dayStart = startOfUtcDay(input.now)

  const usersTotal = input.users.length
  const newUsers = input.users.filter((user) => user.createdAt >= windowStart).length

  const paidPayments = input.payments.filter((payment) => payment.status === 'paid')
  const refundedPayments = input.payments.filter((payment) => payment.status === 'refunded')
  const windowPaid = paidPayments.filter((payment) => new Date(payment.createdAt) >= windowStart)
  const windowRefunded = refundedPayments.filter((payment) => new Date(payment.createdAt) >= windowStart)
  const payingUsers = new Set(paidPayments.map((payment) => payment.userId)).size

  const windowRevenue = windowPaid.reduce((sum, payment) => sum + Math.max(0, payment.amount), 0)
  const refundedRevenue = windowRefunded.reduce((sum, payment) => sum + Math.max(0, payment.amount), 0)

  const activeSubscriptions = input.subscriptions.filter((sub) => sub.status === 'active')
  const trialingSubscriptions = input.subscriptions.filter((sub) => sub.status === 'trialing')
  const pastDueSubscriptions = input.subscriptions.filter(
    (sub) => sub.status === 'past_due' || sub.status === 'unpaid'
  )
  const canceledInWindow = input.subscriptions.filter((sub) => {
    if (sub.status !== 'canceled' && sub.status !== 'expired') return false
    const stamp = sub.canceledAt || sub.updatedAt
    const date = new Date(stamp).getTime()
    return Number.isFinite(date) && date >= windowStart.getTime()
  }).length

  const planById = new Map(input.plans.map((plan) => [plan.id, plan]))
  const planMrr = new Map<string, { subscribers: number; mrrCny: number }>()
  let mrrCny = 0
  for (const sub of activeSubscriptions) {
    const plan = planById.get(sub.planId)
    const price = Math.max(0, plan?.priceCny ?? 0)
    mrrCny += price
    const entry = planMrr.get(sub.planId) ?? { subscribers: 0, mrrCny: 0 }
    entry.subscribers += 1
    entry.mrrCny += price
    planMrr.set(sub.planId, entry)
  }
  const atRiskMrrCny = pastDueSubscriptions.reduce(
    (sum, sub) => sum + Math.max(0, planById.get(sub.planId)?.priceCny ?? 0),
    0
  )
  const usernameById = new Map(input.users.map((user) => [user.id, user.username || user.id]))
  const atRiskSubscriptions = pastDueSubscriptions
    .map((sub) => ({
      userId: sub.userId,
      username: usernameById.get(sub.userId) ?? sub.userId,
      planId: sub.planId,
      planName: planById.get(sub.planId)?.name ?? sub.planId,
      status: sub.status,
      mrrCny: round2(Math.max(0, planById.get(sub.planId)?.priceCny ?? 0)),
      currentPeriodEnd: sub.currentPeriodEnd ?? null,
    }))
    .sort((left, right) => right.mrrCny - left.mrrCny)

  const trialStarted = input.trialStartedCount
  const trialConverted = new Set(
    input.subscriptions
      .filter((sub) => sub.status === 'active' || sub.status === 'past_due' || sub.status === 'unpaid')
      .map((sub) => sub.userId)
  ).size

  const activePromos = input.promoCodes.filter(
    (promo) => !promo.disabled && promo.usedCount < promo.maxUses
  ).length
  const totalMaxUses = input.promoCodes.reduce((sum, promo) => sum + Math.max(1, promo.maxUses), 0)
  const promoRedemptions = input.promoRedemptions.length

  const dailyMap = new Map<string, { amountCny: number; orders: number }>()
  for (let offset = windowDays - 1; offset >= 0; offset -= 1) {
    const date = new Date(dayStart.getTime() - offset * 24 * 60 * 60 * 1000)
    dailyMap.set(date.toISOString().slice(0, 10), { amountCny: 0, orders: 0 })
  }
  for (const payment of windowPaid) {
    const key = startOfUtcDay(new Date(payment.createdAt)).toISOString().slice(0, 10)
    const entry = dailyMap.get(key)
    if (!entry) continue
    entry.amountCny = round2(entry.amountCny + Math.max(0, payment.amount))
    entry.orders += 1
  }

  return {
    generatedAt: input.now.toISOString(),
    windowDays,
    users: {
      total: usersTotal,
      newInWindow: newUsers,
      paying: payingUsers,
      conversionRate: usersTotal > 0 ? round4(payingUsers / usersTotal) : 0,
    },
    subscriptions: {
      active: activeSubscriptions.length,
      trialing: trialingSubscriptions.length,
      pastDue: pastDueSubscriptions.length,
      canceledInWindow,
    },
    revenue: {
      windowCny: round2(windowRevenue),
      paidOrdersInWindow: windowPaid.length,
      refundedInWindowCny: round2(refundedRevenue),
      arpuCny: usersTotal > 0 ? round2(windowRevenue / usersTotal) : 0,
      arppuCny: payingUsers > 0 ? round2(windowRevenue / payingUsers) : 0,
    },
    mrrCny: round2(mrrCny),
    arrCny: round2(mrrCny * 12),
    atRiskMrrCny: round2(atRiskMrrCny),
    atRiskSubscriptions,
    trial: {
      started: trialStarted,
      converted: trialConverted,
      conversionRate: trialStarted > 0 ? round4(trialConverted / trialStarted) : 0,
    },
    promos: {
      codes: input.promoCodes.length,
      activeCodes: activePromos,
      redemptions: promoRedemptions,
      redemptionRate: totalMaxUses > 0 ? round4(promoRedemptions / totalMaxUses) : 0,
    },
    funnel: summarizeFunnel(input.funnelEvents),
    planBreakdown: Array.from(planMrr.entries())
      .map(([planId, entry]) => ({
        planId,
        name: planById.get(planId)?.name ?? planId,
        subscribers: entry.subscribers,
        mrrCny: round2(entry.mrrCny),
      }))
      .sort((left, right) => right.mrrCny - left.mrrCny),
    dailyRevenue: Array.from(dailyMap.entries())
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([date, entry]) => ({ date, amountCny: entry.amountCny, orders: entry.orders })),
  }
}

export async function getBusinessMetrics(
  options: { now?: Date; windowDays?: number } = {}
): Promise<BusinessMetrics> {
  const now = options.now ?? new Date()
  const windowDays = Math.min(365, Math.max(1, Math.trunc(options.windowDays ?? 30)))

  const [users, subscriptions, payments, promoRows, redemptionRows, trialRows, funnelEvents] = await Promise.all([
    db.user.findMany({ select: { id: true, createdAt: true, username: true } }),
    listSubscriptionRecords(),
    listPaymentRecords(2000),
    db.setting.findMany({
      where: { category: 'promo', key: { startsWith: 'promo:' } },
    }),
    db.setting.findMany({
      where: { category: 'promo-redemption', key: { startsWith: 'promo-redemption:' } },
    }),
    db.setting.findMany({
      where: { key: { startsWith: 'trial:used:' }, category: 'trial' },
    }),
    listFunnelEvents({ days: windowDays, now }).catch(() => [] as FunnelDayEvent[]),
  ])

  const promoCodes = promoRows.flatMap((row) => {
    try {
      const parsed = JSON.parse(row.value) as {
        code?: string
        usedCount?: number
        maxUses?: number
        disabled?: boolean
      }
      if (!parsed?.code) return []
      return [{
        code: parsed.code,
        usedCount: typeof parsed.usedCount === 'number' ? parsed.usedCount : 0,
        maxUses: typeof parsed.maxUses === 'number' ? parsed.maxUses : 1,
        disabled: parsed.disabled === true,
      }]
    } catch {
      return []
    }
  })

  const promoRedemptions = redemptionRows.flatMap((row) => {
    try {
      const parsed = JSON.parse(row.value) as Partial<PromoRedemptionLite>
      if (!parsed?.code || !parsed?.userId) return []
      return [{
        code: parsed.code,
        userId: parsed.userId,
        redeemedAt: parsed.redeemedAt || row.updatedAt?.toISOString?.() || now.toISOString(),
      }]
    } catch {
      return []
    }
  })

  return computeBusinessMetrics({
    users,
    subscriptions,
    payments,
    promoCodes,
    promoRedemptions,
    funnelEvents: Array.isArray(funnelEvents) ? funnelEvents : [],
    trialStartedCount: Array.isArray(trialRows) ? trialRows.length : 0,
    plans: getBillingPlans(),
    now,
    windowDays,
  })
}
