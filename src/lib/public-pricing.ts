// ====================================================
// 公开定价：把内部套餐配置裁剪为可公开展示的结构。
// 仅暴露价格与额度等营销信息，绝不透出 stripePriceId 等内部字段。
// ====================================================

import type { BillingPlan } from '@/lib/billing'

export interface PublicPlan {
  id: string
  name: string
  priceCny: number
  dailyTokenLimit: number
  dailyCostLimit: number
  monthlyTokenLimit: number
  trialDays: number
  purchasable: boolean
  isFree: boolean
  isDefault: boolean
}

export interface PublicPricing {
  plans: PublicPlan[]
  defaultPlanId: string | null
  registrationEnabled: boolean
  requiresInvite: boolean
}

export const STARTER_PREVIEW_PLAN_ID = 'starter-preview'
export const STARTER_PREVIEW_DAILY_TOKEN_LIMIT = 200_000

export function getStarterPreviewPlan(env: NodeJS.ProcessEnv = process.env): BillingPlan {
  const fallbackToken = Number(env.USAGE_DAILY_TOKEN_LIMIT)
  const fallbackCost = Number(env.USAGE_DAILY_COST_LIMIT)
  return {
    id: STARTER_PREVIEW_PLAN_ID,
    name: '体验版',
    dailyTokenLimit: Number.isFinite(fallbackToken) && fallbackToken > 0
      ? fallbackToken
      : STARTER_PREVIEW_DAILY_TOKEN_LIMIT,
    dailyCostLimit: Number.isFinite(fallbackCost) && fallbackCost > 0 ? fallbackCost : 0,
    monthlyTokenLimit: 0,
    priceCny: 0,
    trialDays: 0,
  }
}

export function getEffectiveBillingPlans(plans: BillingPlan[]): BillingPlan[] {
  return plans.length > 0 ? plans : [getStarterPreviewPlan()]
}

export function getEffectiveDefaultBillingPlan(plans: BillingPlan[], defaultPlan: BillingPlan | null): BillingPlan {
  return defaultPlan ?? getEffectiveBillingPlans(plans)[0]
}

export function toPublicPlans(
  plans: BillingPlan[],
  options: { defaultPlanId?: string | null } = {}
): PublicPlan[] {
  const effectivePlans = getEffectiveBillingPlans(plans)
  return effectivePlans
    .map((plan) => {
      const priceCny = Math.max(0, plan.priceCny ?? 0)
      const purchasable = Boolean(
        plan.stripePurchasable || plan.alipayPurchasable || plan.wechatPurchasable
      )
      return {
        id: plan.id,
        name: plan.name,
        priceCny,
        dailyTokenLimit: Math.max(0, plan.dailyTokenLimit),
        dailyCostLimit: Math.max(0, plan.dailyCostLimit),
        monthlyTokenLimit: Math.max(0, plan.monthlyTokenLimit),
        trialDays: Math.max(0, plan.trialDays ?? 0),
        purchasable,
        isFree: priceCny <= 0,
        isDefault: options.defaultPlanId
          ? plan.id === options.defaultPlanId
          : plan.id === effectivePlans[0].id,
      }
    })
    .sort((left, right) => left.priceCny - right.priceCny)
}

export function formatTokenQuota(limit: number): string {
  if (!Number.isFinite(limit) || limit <= 0) return '不限'
  if (limit >= 1_000_000) {
    const millions = limit / 1_000_000
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M tokens`
  }
  if (limit >= 1_000) {
    const thousands = limit / 1_000
    return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}K tokens`
  }
  return `${limit} tokens`
}
