import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import {
  formatMonth,
  getBillingPlans,
  getBillingSummary,
  getUserPlan,
  setUserPlan,
} from '@/lib/billing'
import { readJsonBody } from '@/lib/json-body'
import { db } from '@/lib/db'
import {
  getSubscription,
  isPaymentsEnabled,
  isPlanPurchasable,
  listOpenBillingAlerts,
  listPaymentChannels,
} from '@/lib/payments'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// GET /api/billing?month=YYYY-MM — 当前用户账单摘要（含套餐）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const month = req.nextUrl.searchParams.get('month') || formatMonth()
  const summary = await getBillingSummary(session.userId, month)
  if (!summary) {
    return NextResponse.json({ error: 'month 格式应为 YYYY-MM' }, { status: 400 })
  }
  const plans = getBillingPlans()
  const [subscription, trialUsed, billingAlerts] = await Promise.all([
    getSubscription(session.userId),
    db.setting.findUnique({
      where: { key: `trial:used:${session.userId}` },
      select: { key: true },
    }).catch(() => null),
    listOpenBillingAlerts(session.userId).catch(() => []),
  ])
  const trialPlan = plans.find((plan) => (plan.trialDays ?? 0) > 0)
  const canStartTrial = Boolean(trialPlan) && !trialUsed
  const paymentsEnabled = isPaymentsEnabled()
  return NextResponse.json({
    summary,
    subscription,
    billingAlerts,
    paymentsEnabled,
    canManageStripeBilling: Boolean(paymentsEnabled && subscription?.stripeCustomerId),
    channels: listPaymentChannels(),
    trial: {
      used: Boolean(trialUsed),
      eligible: canStartTrial,
      planId: canStartTrial ? trialPlan?.id ?? null : null,
      days: trialPlan?.trialDays ?? 0,
    },
    plans: plans.map((plan) => ({
      id: plan.id,
      name: plan.name,
      dailyTokenLimit: plan.dailyTokenLimit,
      dailyCostLimit: plan.dailyCostLimit,
      monthlyTokenLimit: plan.monthlyTokenLimit,
      priceCny: plan.priceCny ?? 0,
      stripePurchasable: plan.stripePurchasable,
      alipayPurchasable: plan.alipayPurchasable,
      wechatPurchasable: plan.wechatPurchasable,
      purchasable: isPlanPurchasable(plan, 'stripe') || isPlanPurchasable(plan, 'alipay') || isPlanPurchasable(plan, 'wechat'),
      alipayAmount: plan.alipayAmount ?? plan.priceCny ?? 0,
      trialDays: plan.trialDays ?? 0,
    })),
  })
}

// POST /api/billing — 管理员为用户设置套餐（普通用户不可自助改套餐）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '只有管理员可以调整用户套餐' }, { status: 403 })
  }

  const parsed = await readJsonBody<{ userId?: string; planId?: string }>(req)
  if (!parsed.ok) return parsed.response
  const { userId, planId } = parsed.body
  if (!userId || !planId) {
    return NextResponse.json({ error: 'userId 与 planId 必填' }, { status: 400 })
  }
  const plans = getBillingPlans()
  if (!plans.some((plan) => plan.id === planId)) {
    return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  }
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  const previous = await getUserPlan(userId)
  await setUserPlan(userId, planId)
  const plan = await getUserPlan(userId)
  await recordAudit({
    action: 'billing.plan_changed',
    userId: session.userId,
    resource: `user:${userId}`,
    details: { targetUserId: userId, fromPlanId: previous?.id ?? null, toPlanId: planId },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, userId, plan })
}
