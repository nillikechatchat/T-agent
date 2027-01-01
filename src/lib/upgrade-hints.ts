// ====================================================
// 升级引导：把额度将尽 / 耗尽、试用到期、免费版等信号
// 收敛为一个最高优先级的「升级提示」，供聊天输入区等场景展示。
// 纯函数实现，便于确定性测试；数据聚合见 getUpgradeHint()。
// ====================================================

import { checkUsageQuota, type UsageQuotaStatus } from '@/lib/usage-quota'
import { getSubscription, isPlanPurchasable, listTrialConversionAlerts, type SubscriptionRecord } from '@/lib/payments'
import { getBillingPlans, type BillingPlan } from '@/lib/billing'

export type UpgradeHintTone = 'error' | 'warning' | 'info'

export interface UpgradeHint {
  id: string
  tone: UpgradeHintTone
  title: string
  desc: string
  planId: string
  planName: string
  priceCny: number
  cta: string
}

export interface UpgradeHintInput {
  role: string
  quota: UsageQuotaStatus | null
  subscription: SubscriptionRecord | null
  plans: BillingPlan[]
  trialExpired?: boolean
  trialEndsAt?: string | null
  now?: Date
  purchasablePlanIds?: string[] | null
}

const NEAR_LIMIT_RATIO = 0.8

function ratio(used: number, limit: number): number {
  if (!Number.isFinite(limit) || limit <= 0) return 0
  return Math.max(0, used) / limit
}

function isPaidPlan(plan: BillingPlan): boolean {
  return (plan.priceCny ?? 0) > 0
}

function pickUpgradePlan(plans: BillingPlan[], current: BillingPlan | null): BillingPlan | null {
  const paid = plans.filter(isPaidPlan)
  if (paid.length === 0) return null
  const currentPrice = current && isPaidPlan(current) ? (current.priceCny ?? 0) : 0
  const candidates = paid
    .filter((plan) => (plan.priceCny ?? 0) > currentPrice)
    .sort((left, right) => (left.priceCny ?? 0) - (right.priceCny ?? 0))
  if (candidates.length > 0) return candidates[0]
  // 已是最高付费档：仍推荐当前套餐入口（续费/增购），避免死路。
  return current && isPaidPlan(current) ? current : null
}

function findPlan(plans: BillingPlan[], planId?: string | null): BillingPlan | null {
  if (!planId) return null
  return plans.find((plan) => plan.id === planId) ?? null
}

/**
 * 解析单个最高优先级升级提示；无需升级时返回 null。
 * 优先级：额度耗尽 > 试用已结束 > 额度接近上限 > 试用即将结束 > 免费版引导。
 */
export function resolveUpgradeHint(input: UpgradeHintInput): UpgradeHint | null {
  if (input.role === 'admin') return null
  const plans = input.plans
  if (plans.length === 0) return null

  const currentPlan = findPlan(plans, input.quota?.planId ?? input.subscription?.planId)
  const target = pickUpgradePlan(plans, currentPlan)
  if (!target) return null

  const purchasableIds = input.purchasablePlanIds
  const canPurchase = purchasableIds == null || purchasableIds.includes(target.id)
  const canTrial = (target.trialDays ?? 0) > 0
  const base = {
    planId: target.id,
    planName: target.name,
    priceCny: target.priceCny ?? 0,
    cta: canPurchase || canTrial ? '查看套餐' : '联系管理员',
  }

  if (!canPurchase) {
    return {
      ...base,
      id: canTrial ? `trial-available:${target.id}` : `billing-unavailable:${target.id}`,
      tone: 'info',
      title: canTrial ? `可免费试用「${target.name}」` : '管理员尚未开通自助升级',
      desc: canTrial
        ? `当前部署尚未启用在线支付，但「${target.name}」提供 ${target.trialDays} 天免费试用，点击即可前往套餐中心开启。`
        : `当前部署未配置可用支付渠道或「${target.name}」的购买参数，请联系管理员开通后升级。`,
    }
  }

  const quota = input.quota
  if (quota && quota.enabled && !quota.unlimited) {
    const monthlyExhausted =
      (quota.monthlyTokenLimit ?? 0) > 0 && (quota.monthlyTokensUsed ?? 0) >= (quota.monthlyTokenLimit ?? 1)
    const tokenExhausted = quota.tokensLimit > 0 && quota.tokensUsed >= quota.tokensLimit
    const costExhausted = quota.costLimit > 0 && quota.costUsed >= quota.costLimit
    if (monthlyExhausted || tokenExhausted || costExhausted) {
      return {
        ...base,
        id: `quota-exhausted:${quota.resetAt.slice(0, 10)}`,
        tone: 'error',
        title: '当前套餐额度已用尽',
        desc: monthlyExhausted
          ? '本月 token 额度已用完，升级后可立即恢复高额度执行。'
          : `今日额度已用尽，${new Date(quota.resetAt).toLocaleString('zh-CN')} 重置；升级可立即恢复。`,
      }
    }
  }

  if (input.trialExpired) {
    return {
      ...base,
      id: `trial-expired:${currentPlan?.id ?? 'none'}`,
      tone: 'error',
      title: '免费试用已结束',
      desc: `试用已到期，已回到默认套餐；升级「${target.name}」恢复更高额度与主动推进能力。`,
    }
  }

  if (quota && quota.enabled && !quota.unlimited) {
    const maxRatio = Math.max(
      ratio(quota.tokensUsed, quota.tokensLimit),
      ratio(quota.costUsed, quota.costLimit),
      ratio(quota.monthlyTokensUsed ?? 0, quota.monthlyTokenLimit ?? 0)
    )
    if (maxRatio >= NEAR_LIMIT_RATIO) {
      return {
        ...base,
        id: `quota-near:${quota.resetAt.slice(0, 10)}`,
        tone: 'warning',
        title: '当前套餐额度即将用尽',
        desc: `已使用 ${Math.min(100, Math.round(maxRatio * 100))}%，建议提前升级「${target.name}」，避免任务中途受限。`,
      }
    }
  }

  if (input.trialEndsAt) {
    const ends = new Date(input.trialEndsAt).getTime()
    const now = (input.now ?? new Date()).getTime()
    if (Number.isFinite(ends) && ends > now) {
      const daysLeft = Math.max(0, Math.ceil((ends - now) / (24 * 60 * 60 * 1000)))
      return {
        ...base,
        id: `trial-ending:${input.trialEndsAt.slice(0, 10)}`,
        tone: 'warning',
        title: `免费试用还剩 ${daysLeft} 天`,
        desc: `试用结束后将回到默认套餐，升级「${target.name}」可继续保留高额度。`,
      }
    }
  }

  const alreadyPaid = input.subscription && (
    input.subscription.status === 'active' ||
    input.subscription.status === 'trialing' ||
    input.subscription.status === 'past_due' ||
    input.subscription.status === 'unpaid'
  )
  if (!alreadyPaid && !(currentPlan && isPaidPlan(currentPlan))) {
    return {
      ...base,
      id: `plan-upsell:${target.id}`,
      tone: 'info',
      title: `解锁「${target.name}」`,
      desc: `更高级别的日/月额度与主动推进能力，¥${target.priceCny ?? 0}/月起。`,
    }
  }

  return null
}

/** 服务端聚合当前用户的升级提示（失败时返回 null，不影响主流程）。 */
export async function getUpgradeHint(
  userId: string,
  role: string,
  now: Date = new Date()
): Promise<UpgradeHint | null> {
  try {
    const [quotaCheck, subscription, trialAlerts, plans] = await Promise.all([
      checkUsageQuota(userId, role, now).catch(() => null),
      getSubscription(userId).catch(() => null),
      listTrialConversionAlerts(now, 30).catch(() => []),
      Promise.resolve().then(() => getBillingPlans()).catch(() => []),
    ])
    const alert = trialAlerts.find((item) => item.userId === userId)
    const trialing = subscription?.status === 'trialing'
    const purchasablePlanIds = plans
      .filter((plan) => isPlanPurchasable(plan, 'stripe') || isPlanPurchasable(plan, 'alipay') || isPlanPurchasable(plan, 'wechat'))
      .map((plan) => plan.id)
    return resolveUpgradeHint({
      role,
      quota: quotaCheck?.status ?? null,
      subscription,
      plans,
      purchasablePlanIds,
      trialExpired: Boolean(alert?.isExpired && trialing),
      trialEndsAt: trialing ? (subscription?.currentPeriodEnd ?? null) : null,
      now,
    })
  } catch {
    return null
  }
}
