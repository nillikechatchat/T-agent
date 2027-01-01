// ====================================================
// 支付渠道（Stripe Checkout + Webhook）
//
// 环境变量：
//   STRIPE_SECRET_KEY       Stripe Secret Key（未配置时支付功能关闭）
//   STRIPE_WEBHOOK_SECRET   Webhook 签名密钥（/api/payments/stripe/webhook 验签用）
//   APP_URL                 站点公网地址，用于 Checkout 成功/取消回跳
//   BILLING_PLANS 中每个套餐可带 stripePriceId（Stripe Price ID）与 priceCny（展示价）
//
// 订阅关系存 Setting：key = 'subscription:<userId>'，value 为 JSON：
//   { userId, planId, stripeCustomerId, stripeSubscriptionId, status, currentPeriodEnd, updatedAt }
// ====================================================

import { db } from '@/lib/db'
import { getBillingPlans, setUserPlan, type BillingPlan } from '@/lib/billing'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('payments')

export const SUBSCRIPTION_KEY_PREFIX = 'subscription:'

export interface SubscriptionRecord {
  userId: string
  planId: string
  stripeCustomerId: string
  stripeSubscriptionId: string
  status: string
  currentPeriodEnd: string | null
  updatedAt: string
}

export function isPaymentsEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY)
}

export async function getStripeClient() {
  if (!isPaymentsEnabled()) return null
  try {
    const Stripe = (await import('stripe')).default
    return new Stripe(process.env.STRIPE_SECRET_KEY as string)
  } catch (error) {
    logger.warn('Stripe 初始化失败', { error: error instanceof Error ? error.message : String(error) })
    return null
  }
}

export function subscriptionKey(userId: string): string {
  return `${SUBSCRIPTION_KEY_PREFIX}${userId}`
}

export async function getSubscription(userId: string): Promise<SubscriptionRecord | null> {
  const row = await db.setting.findUnique({ where: { key: subscriptionKey(userId) } })
  if (!row?.value) return null
  try {
    return JSON.parse(row.value) as SubscriptionRecord
  } catch {
    return null
  }
}

export async function saveSubscription(record: SubscriptionRecord): Promise<void> {
  const value = JSON.stringify({ ...record, updatedAt: new Date().toISOString() })
  await db.setting.upsert({
    where: { key: subscriptionKey(record.userId) },
    create: { key: subscriptionKey(record.userId), value, category: 'subscription' },
    update: { value },
  })
}

export function findPlanByStripePrice(priceId: string): BillingPlan | null {
  const plans = getBillingPlans()
  return plans.find((plan) => plan.stripePriceId === priceId) ?? null
}

export function resolvePlanForSubscription(planId: string | undefined, priceId?: string | null): BillingPlan | null {
  if (planId) {
    const byId = getBillingPlans().find((plan) => plan.id === planId)
    if (byId) return byId
  }
  if (priceId) {
    const byPrice = findPlanByStripePrice(priceId)
    if (byPrice) return byPrice
  }
  return null
}

/**
 * 根据 Stripe 订阅状态应用套餐：active/trialing 生效，其余状态回退默认套餐。
 */
export async function applySubscriptionStatus(options: {
  userId: string
  planId?: string
  priceId?: string | null
  status: string
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  currentPeriodEnd?: string | null
}): Promise<{ planId: string; active: boolean } | null> {
  const active = options.status === 'active' || options.status === 'trialing'
  const plan = resolvePlanForSubscription(options.planId, options.priceId)
  const targetPlanId = active && plan ? plan.id : (process.env.BILLING_DEFAULT_PLAN || getBillingPlans()[0]?.id || '')
  if (active && !plan) {
    logger.warn('订阅对应的套餐不存在，跳过套餐变更', { userId: options.userId, planId: options.planId, priceId: options.priceId })
    return null
  }
  if (targetPlanId) await setUserPlan(options.userId, targetPlanId)
  await saveSubscription({
    userId: options.userId,
    planId: targetPlanId,
    stripeCustomerId: options.stripeCustomerId || '',
    stripeSubscriptionId: options.stripeSubscriptionId || '',
    status: options.status,
    currentPeriodEnd: options.currentPeriodEnd ?? null,
    updatedAt: new Date().toISOString(),
  })
  return { planId: targetPlanId, active }
}
