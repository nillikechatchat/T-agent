import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { formatMonth, getBillingPlans, getBillingSummary } from '@/lib/billing'
import { getUpgradeHint } from '@/lib/upgrade-hints'
import { getSubscription, isPaymentsEnabled, isPlanPurchasable } from '@/lib/payments'
import { checkUsageQuota } from '@/lib/usage-quota'

export const dynamic = 'force-dynamic'

// GET /api/billing/upgrade-hint — 当前用户的最高优先级升级提示
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const now = new Date()
  const [hint, subscription, quotaCheck, summary] = await Promise.all([
    getUpgradeHint(session.userId, session.role, now),
    getSubscription(session.userId).catch(() => null),
    checkUsageQuota(session.userId, session.role, now).catch(() => null),
    getBillingSummary(session.userId, formatMonth(now)).catch(() => null),
  ])
  const quota = quotaCheck?.status ?? null
  const plans = getBillingPlans()
  const currentPlanId = quota?.planId || subscription?.planId
  const currentPlan = plans.find((plan) => plan.id === currentPlanId) ?? null
  const purchasable = (planId?: string) => {
    const plan = plans.find((item) => item.id === planId)
    return Boolean(plan && (isPlanPurchasable(plan, 'stripe') || isPlanPurchasable(plan, 'alipay') || isPlanPurchasable(plan, 'wechat')))
  }
  return NextResponse.json({
    hint,
    usage: {
      month: summary?.month ?? formatMonth(now),
      totalTokens: summary?.totalTokens ?? null,
      totalCost: summary?.cost ?? null,
      runs: summary?.runs ?? null,
      dailyTokens: quota?.tokensUsed ?? null,
      dailyTokensLimit: quota?.tokensLimit ?? null,
      dailyCost: quota?.costUsed ?? null,
      dailyCostLimit: quota?.costLimit ?? null,
      monthlyTokensUsed: quota?.monthlyTokensUsed ?? null,
      monthlyTokensLimit: quota?.monthlyTokenLimit ?? null,
      resetAt: quota?.resetAt ?? null,
      planId: currentPlanId ?? null,
      planName: currentPlan?.name ?? null,
    },
    upgrade: hint
      ? {
        planId: hint.planId,
        planName: hint.planName,
        priceCny: hint.priceCny,
        purchasable: purchasable(hint.planId),
        currentPlanPurchasable: purchasable(currentPlanId),
      }
      : null,
    paymentsEnabled: isPaymentsEnabled(),
  })
}
