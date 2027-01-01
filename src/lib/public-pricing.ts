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

export function toPublicPlans(
  plans: BillingPlan[],
  options: { defaultPlanId?: string | null } = {}
): PublicPlan[] {
  return plans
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
        isDefault: plan.id === options.defaultPlanId,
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
