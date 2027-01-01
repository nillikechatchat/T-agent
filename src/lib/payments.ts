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
import { recordFunnelEvent } from '@/lib/funnel-events'
import { createNamedLogger } from '@/lib/logger'
import { createSign, createVerify } from 'node:crypto'

const logger = createNamedLogger('payments')

export const SUBSCRIPTION_KEY_PREFIX = 'subscription:'

export interface SubscriptionRecord {
  userId: string
  planId: string
  stripeCustomerId: string
  stripeSubscriptionId: string
  status: string
  currentPeriodEnd: string | null
  cancelAtPeriodEnd?: boolean
  canceledAt?: string | null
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

export async function createStripeBillingPortalSession(
  userId: string,
  returnUrl: string
): Promise<{ ok: true; url: string } | { ok: false; reason: string; status: number }> {
  if (!isPaymentsEnabled()) {
    return { ok: false, reason: '未配置 Stripe 支付渠道', status: 503 }
  }
  const subscription = await getSubscription(userId)
  if (!subscription?.stripeCustomerId) {
    return { ok: false, reason: '当前账号没有可管理的 Stripe 订阅', status: 409 }
  }
  const stripe = await getStripeClient()
  if (!stripe) {
    return { ok: false, reason: 'Stripe 初始化失败', status: 503 }
  }
  try {
    const session = await stripe.billingPortal.sessions.create({
      customer: subscription.stripeCustomerId,
      return_url: returnUrl,
    })
    if (!session.url) {
      return { ok: false, reason: 'Stripe 未返回客户门户地址', status: 502 }
    }
    return { ok: true, url: session.url }
  } catch (error) {
    logger.warn('Stripe 客户门户创建失败', {
      userId,
      customerId: subscription.stripeCustomerId,
      error: error instanceof Error ? error.message : String(error),
    })
    return {
      ok: false,
      reason: `打开 Stripe 客户门户失败: ${error instanceof Error ? error.message : '未知错误'}`,
      status: 502,
    }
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

/** 列出全部订阅记录（管理员经营指标 / 巡检使用），损坏记录自动跳过。 */
export async function listSubscriptionRecords(): Promise<SubscriptionRecord[]> {
  const rows = await db.setting.findMany({
    where: { category: 'subscription', key: { startsWith: SUBSCRIPTION_KEY_PREFIX } },
    orderBy: { updatedAt: 'desc' },
  })
  if (!Array.isArray(rows)) return []
  const records: SubscriptionRecord[] = []
  for (const row of rows) {
    try {
      const record = JSON.parse(row.value) as SubscriptionRecord
      if (record?.userId) records.push(record)
    } catch {
      continue
    }
  }
  return records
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

const ENTITLED_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing'])
const GRACE_SUBSCRIPTION_STATUSES = new Set(['past_due', 'unpaid'])

/**
 * 根据 Stripe 订阅状态应用套餐：active/trialing 立即生效；
 * past_due/unpaid 在宽限期内保留当前套餐，避免一次扣款失败就中断服务；
 * 其余状态回退默认套餐。
 */
export async function applySubscriptionStatus(options: {
  userId: string
  planId?: string
  priceId?: string | null
  status: string
  stripeCustomerId?: string
  stripeSubscriptionId?: string
  currentPeriodEnd?: string | null
  cancelAtPeriodEnd?: boolean
  canceledAt?: string | null
}): Promise<{ planId: string; active: boolean } | null> {
  const entitledStatus = ENTITLED_SUBSCRIPTION_STATUSES.has(options.status)
  const graceStatus = GRACE_SUBSCRIPTION_STATUSES.has(options.status)
  const existing = graceStatus ? await getSubscription(options.userId) : null
  const plan =
    resolvePlanForSubscription(options.planId, options.priceId) ||
    (graceStatus && existing
      ? getBillingPlans().find((item) => item.id === existing.planId) ?? null
      : null)
  const entitled = entitledStatus || (graceStatus && Boolean(plan))
  const targetPlanId = entitled && plan
    ? plan.id
    : (process.env.BILLING_DEFAULT_PLAN || getBillingPlans()[0]?.id || '')
  if (entitledStatus && !plan) {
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
    currentPeriodEnd: options.currentPeriodEnd ?? existing?.currentPeriodEnd ?? null,
    cancelAtPeriodEnd: options.cancelAtPeriodEnd ?? false,
    canceledAt: options.canceledAt ?? null,
    updatedAt: new Date().toISOString(),
  })
  return { planId: targetPlanId, active: entitled }
}

/** 周期末取消订阅（Stripe 同步设置 cancel_at_period_end；本地订阅仅记录不再续费） */
export async function cancelSubscriptionAtPeriodEnd(
  userId: string,
  now: Date = new Date()
): Promise<{ ok: true; currentPeriodEnd: string | null; stripeSynced: boolean } | { ok: false; reason: string }> {
  const record = await getSubscription(userId)
  if (!record) return { ok: false, reason: '当前没有可取消的订阅' }
  if (
    record.status !== 'active' &&
    record.status !== 'trialing' &&
    record.status !== 'past_due' &&
    record.status !== 'unpaid'
  ) {
    return { ok: false, reason: `订阅状态为 ${record.status}，无需取消` }
  }
  if (record.cancelAtPeriodEnd) {
    return { ok: true, currentPeriodEnd: record.currentPeriodEnd, stripeSynced: false }
  }

  let stripeSynced = false
  if (record.stripeSubscriptionId && isPaymentsEnabled()) {
    const stripe = await getStripeClient()
    if (stripe) {
      try {
        await stripe.subscriptions.update(record.stripeSubscriptionId, { cancel_at_period_end: true })
        stripeSynced = true
      } catch (error) {
        logger.warn('Stripe 订阅取消失败', {
          userId,
          subscriptionId: record.stripeSubscriptionId,
          error: error instanceof Error ? error.message : String(error),
        })
        return { ok: false, reason: '支付渠道取消失败，请稍后重试或联系客服' }
      }
    }
  }

  await saveSubscription({
    ...record,
    cancelAtPeriodEnd: true,
    canceledAt: now.toISOString(),
    updatedAt: now.toISOString(),
  })
  return { ok: true, currentPeriodEnd: record.currentPeriodEnd, stripeSynced }
}

/** 恢复自动续费（周期结束前撤销 cancel_at_period_end） */
export async function reactivateSubscription(
  userId: string,
  now: Date = new Date()
): Promise<{ ok: true; currentPeriodEnd: string | null; stripeSynced: boolean } | { ok: false; reason: string }> {
  const record = await getSubscription(userId)
  if (!record) return { ok: false, reason: '当前没有可恢复的订阅' }
  if (record.status !== 'active' && record.status !== 'trialing') {
    return { ok: false, reason: `订阅状态为 ${record.status}，无法恢复` }
  }
  if (!record.cancelAtPeriodEnd) {
    return { ok: true, currentPeriodEnd: record.currentPeriodEnd, stripeSynced: false }
  }

  let stripeSynced = false
  if (record.stripeSubscriptionId && isPaymentsEnabled()) {
    const stripe = await getStripeClient()
    if (stripe) {
      try {
        await stripe.subscriptions.update(record.stripeSubscriptionId, { cancel_at_period_end: false })
        stripeSynced = true
      } catch (error) {
        logger.warn('Stripe 订阅恢复失败', {
          userId,
          subscriptionId: record.stripeSubscriptionId,
          error: error instanceof Error ? error.message : String(error),
        })
        return { ok: false, reason: '支付渠道恢复失败，请稍后重试或联系客服' }
      }
    }
  }

  await saveSubscription({
    ...record,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    updatedAt: now.toISOString(),
  })
  return { ok: true, currentPeriodEnd: record.currentPeriodEnd, stripeSynced }
}

/**
 * 订阅到期巡检：active/trialing/past_due/unpaid 的订阅在周期结束并超过宽限期后，
 * 回退默认套餐并标记为 expired。返回被处理的用户数。
 */
export async function expireOverdueSubscriptions(
  now: Date = new Date(),
  graceDays: number = Number(process.env.SUBSCRIPTION_GRACE_DAYS || 3)
): Promise<number> {
  const graceMs = Math.max(0, graceDays) * 24 * 60 * 60 * 1000
  const rows = await db.setting.findMany({
    where: { category: 'subscription', key: { startsWith: SUBSCRIPTION_KEY_PREFIX } },
  })
  let expired = 0
  for (const row of rows) {
    let record: SubscriptionRecord
    try {
      record = JSON.parse(row.value) as SubscriptionRecord
    } catch {
      continue
    }
    if (!record?.userId) continue
    const entitled = ENTITLED_SUBSCRIPTION_STATUSES.has(record.status)
    const graceStatus = GRACE_SUBSCRIPTION_STATUSES.has(record.status)
    if (!entitled && !graceStatus) continue
    const periodEnd = record.currentPeriodEnd || (graceStatus ? record.updatedAt : null)
    if (!periodEnd) continue
    const end = new Date(periodEnd).getTime()
    if (!Number.isFinite(end) || now.getTime() <= end + graceMs) continue
    const defaultPlanId = process.env.BILLING_DEFAULT_PLAN || getBillingPlans()[0]?.id || ''
    if (defaultPlanId) await setUserPlan(record.userId, defaultPlanId)
    await saveSubscription({
      ...record,
      planId: defaultPlanId,
      status: 'expired',
      updatedAt: new Date().toISOString(),
    })
    expired += 1
    logger.warn('订阅已过期，回退默认套餐', { userId: record.userId, planId: record.planId })
  }
  return expired
}

export interface SubscriptionReminder {
  id: string
  userId: string
  planId: string
  status: 'active' | 'trialing'
  isTrial: boolean
  cancelAtPeriodEnd: boolean
  daysLeft: number
  currentPeriodEnd: string
}

/**
 * 开启套餐试用：每个用户仅可试用一次（Setting('trial:used:<userId>')）。
 * 成功后写入 trialing 订阅，到期由 expireOverdueSubscriptions 自动降级。
 */
export async function startPlanTrial(
  userId: string,
  planId: string,
  now: Date = new Date()
): Promise<{ ok: true; trialEndsAt: string } | { ok: false; reason: string }> {
  const plan = getBillingPlans().find((item) => item.id === planId)
  if (!plan) return { ok: false, reason: '套餐不存在' }
  const trialDays = Math.max(1, Math.trunc(plan.trialDays ?? 0))
  if (!plan.trialDays || trialDays <= 0) return { ok: false, reason: '该套餐不支持试用' }
  const usedKey = `trial:used:${userId}`
  const used = await db.setting.findUnique({ where: { key: usedKey } })
  if (used) return { ok: false, reason: '每个账号仅可试用一次' }
  const end = new Date(now.getTime() + trialDays * 24 * 60 * 60 * 1000)
  await setUserPlan(userId, plan.id)
  await saveSubscription({
    userId,
    planId: plan.id,
    stripeCustomerId: '',
    stripeSubscriptionId: '',
    status: 'trialing',
    currentPeriodEnd: end.toISOString(),
    updatedAt: new Date().toISOString(),
  })
  await db.setting.upsert({
    where: { key: usedKey },
    create: { key: usedKey, value: JSON.stringify({ userId, planId: plan.id, usedAt: now.toISOString() }), category: 'trial' },
    update: { value: JSON.stringify({ userId, planId: plan.id, usedAt: now.toISOString() }) },
  })
  return { ok: true, trialEndsAt: end.toISOString() }
}

export interface PaymentRecord {
  id: string
  provider: PaymentProviderId
  userId: string
  planId: string
  amount: number
  tradeNo: string
  outTradeNo?: string
  status: string
  createdAt: string
  updatedAt?: string
  note?: string
  stripePaymentIntentId?: string
  stripeChargeId?: string
}

export interface PaymentRecordFilter {
  userId?: string
  status?: string
  provider?: string
}

export const PAYMENT_ORDER_KEY_PREFIX = 'payment-order:'

export type PaymentOrderStatus = 'pending' | 'paid' | 'closed' | 'expired'

export interface PaymentOrder {
  id: string
  outTradeNo: string
  provider: 'alipay' | 'wechat'
  userId: string
  planId: string
  amount: number
  months: number
  status: 'pending' | 'paid' | 'closed'
  createdAt: string
  updatedAt: string
  expiresAt: string
  paidAt?: string
  tradeNo?: string
}

export function paymentOrderKey(outTradeNo: string): string {
  return `${PAYMENT_ORDER_KEY_PREFIX}${outTradeNo}`
}

export async function createPaymentOrder(options: {
  outTradeNo: string
  provider: 'alipay' | 'wechat'
  userId: string
  planId: string
  amount: number
  months: number
  ttlMinutes?: number
  now?: Date
}): Promise<PaymentOrder> {
  const now = options.now ?? new Date()
  const ttlMinutes = Math.min(120, Math.max(5, Math.trunc(options.ttlMinutes ?? 30)))
  const order: PaymentOrder = {
    id: paymentOrderKey(options.outTradeNo),
    outTradeNo: options.outTradeNo,
    provider: options.provider,
    userId: options.userId,
    planId: options.planId,
    amount: Number(options.amount.toFixed(2)),
    months: Math.max(1, Math.trunc(options.months)),
    status: 'pending',
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + ttlMinutes * 60_000).toISOString(),
  }
  await db.setting.upsert({
    where: { key: order.id },
    create: { key: order.id, value: JSON.stringify(order), category: 'payment-order' },
    update: { value: JSON.stringify(order) },
  })
  void recordFunnelEvent('checkout_started').catch(() => {})
  return order
}

export async function getPaymentOrder(outTradeNo: string): Promise<PaymentOrder | null> {
  const row = await db.setting.findUnique({ where: { key: paymentOrderKey(outTradeNo) } })
  if (!row?.value) return null
  try {
    const parsed = JSON.parse(row.value) as PaymentOrder
    return parsed?.outTradeNo ? parsed : null
  } catch {
    return null
  }
}

export async function getPaymentOrderForUser(
  outTradeNo: string,
  userId: string
): Promise<PaymentOrder | null> {
  const order = await getPaymentOrder(outTradeNo)
  return order && order.userId === userId ? order : null
}

export function resolvePaymentOrderStatus(
  order: PaymentOrder,
  now: Date = new Date()
): PaymentOrderStatus {
  if (order.status !== 'pending') return order.status
  const expiresAt = new Date(order.expiresAt).getTime()
  if (Number.isFinite(expiresAt) && now.getTime() > expiresAt) return 'expired'
  return 'pending'
}

export interface TrialConversionAlert {
  id: string
  userId: string
  planId: string
  daysLeft: number
  isExpired: boolean
  trialEndsAt: string
}

/**
 * 试用结束前转化提醒：已过期但尚未被订阅巡检降级时也立即提示。
 */
export async function listTrialConversionAlerts(
  now: Date = new Date(),
  remindDays: number = Number(process.env.TRIAL_REMIND_DAYS || 3)
): Promise<TrialConversionAlert[]> {
  const remindMs = Math.max(0, remindDays) * 24 * 60 * 60 * 1000
  const rows = await db.setting.findMany({
    where: { category: 'subscription', key: { startsWith: SUBSCRIPTION_KEY_PREFIX } },
  })
  const alerts: TrialConversionAlert[] = []
  if (!Array.isArray(rows)) return alerts
  for (const row of rows) {
    let record: SubscriptionRecord
    try {
      record = JSON.parse(row.value) as SubscriptionRecord
    } catch {
      continue
    }
    if (!record?.userId || record.status !== 'trialing' || !record.currentPeriodEnd) continue
    const end = new Date(record.currentPeriodEnd).getTime()
    if (!Number.isFinite(end)) continue
    const diff = end - now.getTime()
    const isExpired = diff <= 0
    if (!isExpired && diff > remindMs) continue
    alerts.push({
      id: `trial-conversion-${record.userId}-${record.currentPeriodEnd.slice(0, 10)}`,
      userId: record.userId,
      planId: record.planId,
      daysLeft: isExpired ? 0 : Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000))),
      isExpired,
      trialEndsAt: record.currentPeriodEnd,
    })
  }
  return alerts
}

export interface BillingAlert {
  id: string
  provider: 'stripe'
  type: 'payment_failed'
  userId: string
  subscriptionId: string
  invoiceId?: string
  amount?: number
  message: string
  status: 'open' | 'resolved'
  createdAt: string
  updatedAt: string
  resolvedAt?: string
}

export function billingAlertKey(userId: string, subscriptionId?: string, invoiceId?: string): string {
  return `billing-alert:${userId}:${subscriptionId || invoiceId || 'stripe'}`
}

export async function findSubscriptionByStripeReference(options: {
  customerId?: string
  subscriptionId?: string
}): Promise<{ userId: string; record: SubscriptionRecord } | null> {
  if (!options.customerId && !options.subscriptionId) return null
  const rows = await db.setting.findMany({
    where: { category: 'subscription', key: { startsWith: SUBSCRIPTION_KEY_PREFIX } },
  })
  if (!Array.isArray(rows)) return null
  for (const row of rows) {
    try {
      const record = JSON.parse(row.value) as SubscriptionRecord
      if (!record?.userId) continue
      if (options.customerId && record.stripeCustomerId === options.customerId) {
        return { userId: record.userId, record }
      }
      if (options.subscriptionId && record.stripeSubscriptionId === options.subscriptionId) {
        return { userId: record.userId, record }
      }
    } catch {
      continue
    }
  }
  return null
}

export async function recordStripePaymentFailure(options: {
  userId: string
  subscriptionId?: string
  invoiceId?: string
  amount?: number
  message?: string
}): Promise<BillingAlert> {
  const now = new Date().toISOString()
  const id = billingAlertKey(options.userId, options.subscriptionId, options.invoiceId)
  const alert: BillingAlert = {
    id,
    provider: 'stripe',
    type: 'payment_failed',
    userId: options.userId,
    subscriptionId: options.subscriptionId || '',
    invoiceId: options.invoiceId,
    amount: options.amount,
    message: options.message || 'Stripe 自动续费扣款失败，请检查支付方式或余额',
    status: 'open',
    createdAt: now,
    updatedAt: now,
  }
  const value = JSON.stringify(alert)
  await db.setting.upsert({
    where: { key: id },
    create: { key: id, value, category: 'billing-alert' },
    update: { value },
  })
  return alert
}

export async function listAllOpenBillingAlerts(): Promise<BillingAlert[]> {
  const rows = await db.setting.findMany({
    where: { category: 'billing-alert', key: { startsWith: 'billing-alert:' } },
  })
  if (!Array.isArray(rows)) return []
  const alerts: BillingAlert[] = []
  for (const row of rows) {
    try {
      const alert = JSON.parse(row.value) as BillingAlert
      if (alert?.userId && alert.status === 'open') alerts.push(alert)
    } catch {
      continue
    }
  }
  return alerts.sort((left, right) => new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime())
}

export async function listOpenBillingAlerts(userId: string): Promise<BillingAlert[]> {
  if (!userId) return []
  const alerts = await listAllOpenBillingAlerts()
  return alerts.filter((alert) => alert.userId === userId)
}

export async function clearBillingAlerts(userId: string, subscriptionId?: string): Promise<number> {
  const rows = await db.setting.findMany({
    where: { category: 'billing-alert', key: { startsWith: `billing-alert:${userId}:` } },
  })
  if (!Array.isArray(rows)) return 0
  let cleared = 0
  const now = new Date().toISOString()
  for (const row of rows) {
    let alert: BillingAlert
    try {
      alert = JSON.parse(row.value) as BillingAlert
    } catch {
      continue
    }
    if (alert?.userId !== userId || alert.status !== 'open') continue
    if (subscriptionId && alert.subscriptionId && alert.subscriptionId !== subscriptionId) continue
    const resolved: BillingAlert = {
      ...alert,
      status: 'resolved',
      updatedAt: now,
      resolvedAt: now,
    }
    await db.setting.update({
      where: { key: alert.id || row.key },
      data: { value: JSON.stringify(resolved) },
    })
    cleared += 1
  }
  return cleared
}

export async function markPaymentOrderPaid(options: {
  outTradeNo?: string
  tradeNo: string
  paidAt?: string
  userId?: string
  now?: Date
}): Promise<PaymentOrder | null> {
  if (!options.outTradeNo) return null
  const order = await getPaymentOrder(options.outTradeNo)
  if (!order) return null
  if (options.userId && order.userId !== options.userId) {
    logger.warn('支付订单用户不匹配，跳过订单状态更新', {
      outTradeNo: options.outTradeNo,
      orderUserId: order.userId,
      callbackUserId: options.userId,
    })
    return null
  }
  if (order.status === 'paid') return order
  const now = options.now ?? new Date()
  const paidAt = options.paidAt ? new Date(options.paidAt) : now
  const updated: PaymentOrder = {
    ...order,
    status: 'paid',
    tradeNo: options.tradeNo,
    paidAt: Number.isFinite(paidAt.getTime()) ? paidAt.toISOString() : now.toISOString(),
    updatedAt: now.toISOString(),
  }
  await db.setting.update({
    where: { key: updated.id },
    data: { value: JSON.stringify(updated) },
  })
  return updated
}

async function fetchPaymentRecords(limit: number, filter: PaymentRecordFilter = {}): Promise<PaymentRecord[]> {
  const hasFilter = Boolean(filter.userId || filter.status || filter.provider)
  const take = hasFilter
    ? Math.min(2000, Math.max(200, Math.trunc(limit) * 20))
    : Math.min(200, Math.max(1, Math.trunc(limit)))
  const rows = await db.setting.findMany({
    where: { category: 'payment' },
    orderBy: { updatedAt: 'desc' },
    take,
  })
  if (!Array.isArray(rows)) return []
  const records: PaymentRecord[] = []
  for (const row of rows) {
    try {
      const parsed = JSON.parse(row.value) as Partial<PaymentRecord>
      if (!parsed || !parsed.tradeNo || !parsed.userId) continue
      if (filter.userId && parsed.userId !== filter.userId) continue
      if (filter.status && (parsed.status || 'paid') !== filter.status) continue
      if (filter.provider && (parsed.provider || '') !== filter.provider) continue
      records.push({
        id: parsed.id || row.key,
        provider: parsed.provider || (row.key.startsWith('alipay:') ? 'alipay' : 'stripe'),
        userId: parsed.userId,
        planId: parsed.planId || '',
        amount: Number(parsed.amount ?? 0),
        tradeNo: parsed.tradeNo,
        outTradeNo: typeof parsed.outTradeNo === 'string' ? parsed.outTradeNo : undefined,
        status: parsed.status || 'paid',
        createdAt: parsed.createdAt || row.updatedAt?.toISOString?.() || new Date().toISOString(),
        updatedAt: parsed.updatedAt || row.updatedAt?.toISOString?.() || undefined,
        note: typeof parsed.note === 'string' ? parsed.note : undefined,
        stripePaymentIntentId: typeof parsed.stripePaymentIntentId === 'string' ? parsed.stripePaymentIntentId : undefined,
        stripeChargeId: typeof parsed.stripeChargeId === 'string' ? parsed.stripeChargeId : undefined,
      })
    } catch {
      // 忽略损坏的流水记录
    }
    if (records.length >= Math.max(1, Math.trunc(limit))) break
  }
  return records
}

/** 管理员查询全站支付流水（按时间倒序） */
export async function listPaymentRecords(
  limit = 50,
  filter: PaymentRecordFilter = {}
): Promise<PaymentRecord[]> {
  return fetchPaymentRecords(limit, filter)
}

/** 用户查询自己的支付流水（按时间倒序） */
export async function listUserPaymentRecords(userId: string, limit = 50): Promise<PaymentRecord[]> {
  return fetchPaymentRecords(limit, { userId })
}

/** 支付流水 CSV（供用户对账 / 财务导出） */
export function paymentRecordsToCsv(records: PaymentRecord[]): string {
  const cell = (value: unknown) => {
    const text = String(value ?? '')
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines = [
    ['id', 'provider', 'trade_no', 'out_trade_no', 'plan_id', 'amount_cny', 'status', 'created_at', 'updated_at', 'note'].join(','),
    ...records.map((record) => [
      record.id,
      record.provider,
      record.tradeNo,
      record.outTradeNo || '',
      record.planId,
      record.amount.toFixed(2),
      record.status,
      record.createdAt,
      record.updatedAt || '',
      record.note || '',
    ].map(cell).join(',')),
  ]
  return `\uFEFF${lines.join('\n')}`
}

function csvCell(value: unknown): string {
  const text = String(value ?? '')
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** 生成单笔订单收据 CSV（仅包含该笔订单的合规字段，供客户对账与报销） */
export function paymentReceiptToCsv(record: PaymentRecord): string {
  const fields: Array<[string, unknown]> = [
    ['receipt_no', record.tradeNo],
    ['merchant_order_no', record.outTradeNo || ''],
    ['order_id', record.id],
    ['transaction_time', record.createdAt],
    ['provider', record.provider],
    ['plan_id', record.planId],
    ['amount_cny', Number(record.amount || 0).toFixed(2)],
    ['status', record.status],
    ['note', record.note || ''],
  ]
  return `\uFEFF${fields.map(([key, value]) => [key, csvCell(value)].join(',')).join('\n')}`
}

export type PaymentRecordStatus = 'paid' | 'refunded' | 'closed'

/** 人工对账：更新本地支付流水状态（不调用支付渠道退款接口） */
export async function updatePaymentRecordStatus(
  id: string,
  status: PaymentRecordStatus,
  note?: string
): Promise<PaymentRecord | null> {
  const row = await db.setting.findUnique({ where: { key: id } })
  if (!row) return null
  let parsed: PaymentRecord
  try {
    parsed = JSON.parse(row.value) as PaymentRecord
  } catch {
    return null
  }
  if (!parsed?.tradeNo || !parsed?.userId) return null
  const updated: PaymentRecord = {
    ...parsed,
    status,
    note: note || parsed.note,
    updatedAt: new Date().toISOString(),
  }
  await db.setting.update({ where: { key: id }, data: { value: JSON.stringify(updated) } })
  return updated
}

/** 记录 Stripe 支付成功流水（按订阅号幂等） */
export async function recordStripePayment(options: {
  userId: string
  planId: string
  tradeNo: string
  amount: number
  paymentIntentId?: string
  chargeId?: string
}): Promise<void> {
  if (!options.tradeNo) return
  const key = `stripe:paid:${options.tradeNo}`
  const existing = await db.setting.findUnique({ where: { key } })
  if (existing) {
    try {
      const parsed = JSON.parse(existing.value) as PaymentRecord
      let changed = false
      if (options.paymentIntentId && !parsed.stripePaymentIntentId) {
        parsed.stripePaymentIntentId = options.paymentIntentId
        changed = true
      }
      if (options.chargeId && !parsed.stripeChargeId) {
        parsed.stripeChargeId = options.chargeId
        changed = true
      }
      if (changed) {
        await db.setting.update({ where: { key }, data: { value: JSON.stringify(parsed) } })
      }
    } catch {
      // 旧流水损坏时保持原状，避免重复事件覆盖
    }
    return
  }
  const value = JSON.stringify({
    id: key,
    provider: 'stripe',
    userId: options.userId,
    planId: options.planId,
    amount: options.amount,
    tradeNo: options.tradeNo,
    status: 'paid',
    createdAt: new Date().toISOString(),
    stripePaymentIntentId: options.paymentIntentId,
    stripeChargeId: options.chargeId,
  })
  await db.setting.upsert({
    where: { key },
    create: { key, value, category: 'payment' },
    update: { value },
  })
}

// ====================================================
// 支付渠道抽象（Stripe / 支付宝当面付 / 人工对公）
// ====================================================

export type PaymentProviderId = 'stripe' | 'alipay' | 'wechat' | 'manual'

export interface PaymentChannelInfo {
  id: PaymentProviderId
  label: string
  enabled: boolean
}

export function isAlipayEnabled(): boolean {
  return Boolean(process.env.ALIPAY_APP_ID && process.env.ALIPAY_PRIVATE_KEY)
}

export function isWechatPayEnabled(): boolean {
  return Boolean(process.env.WECHAT_PAY_MCH_ID && process.env.WECHAT_PAY_API_V3_KEY)
}

export function listPaymentChannels(): PaymentChannelInfo[] {
  return [
    { id: 'stripe', label: 'Stripe 订阅', enabled: isPaymentsEnabled() },
    { id: 'alipay', label: '支付宝当面付', enabled: isAlipayEnabled() },
    { id: 'wechat', label: '微信支付 Native', enabled: isWechatPayEnabled() },
    { id: 'manual', label: '对公转账 / 人工开通', enabled: true },
  ]
}

export function resolveWechatAmount(plan: BillingPlan): number | null {
  const amount = plan.alipayAmount && plan.alipayAmount > 0 ? plan.alipayAmount : (plan.priceCny ?? 0)
  return amount > 0 ? Math.round(amount * 100) : null
}

export function resolveAlipayAmount(plan: BillingPlan): number | null {
  const amount = plan.alipayAmount && plan.alipayAmount > 0 ? plan.alipayAmount : (plan.priceCny ?? 0)
  return amount > 0 ? Number(amount.toFixed(2)) : null
}

/** 按渠道判断套餐是否可购买 */
export function isPlanPurchasable(plan: BillingPlan, channel: PaymentProviderId): boolean {
  if (channel === 'stripe') {
    return plan.stripePurchasable !== false && Boolean(plan.stripePriceId) && isPaymentsEnabled()
  }
  if (channel === 'alipay') {
    return plan.alipayPurchasable !== false && isAlipayEnabled() && resolveAlipayAmount(plan) !== null
  }
  if (channel === 'wechat') {
    return plan.wechatPurchasable !== false && isWechatPayEnabled() && resolveWechatAmount(plan) !== null
  }
  return false
}

/** 微信支付 v3：请求体签名（SHA256-RSA，不含证书序列号字段） */
export function signWechatRequest(params: {
  method: string
  url: string
  timestamp: string
  nonce: string
  body: string
}): string {
  const message = `${params.method}\n${params.url}\n${params.timestamp}\n${params.nonce}\n${params.body}\n`
  const privateKey = normalizePemKey(process.env.WECHAT_PAY_PRIVATE_KEY || '', 'PRIVATE KEY')
  return createSign('RSA-SHA256').update(message, 'utf8').sign(privateKey, 'base64')
}

/** 微信支付 v3：应答/回调验签（Wechatpay-Signature），平台证书需单独管理 */
export function verifyWechatSignature(params: {
  timestamp: string
  nonce: string
  body: string
  signature: string
  serial: string
}): boolean {
  const platformKey = process.env.WECHAT_PAY_PUBLIC_KEY || ''
  if (!platformKey) return false
  // 平台证书或公钥均可；已含 PEM 头时原样使用，避免 normalizePemKey 破坏头尾。
  const publicKey = platformKey.includes('-----BEGIN') ? platformKey : normalizePemKey(platformKey, 'PUBLIC KEY')
  const message = `${params.timestamp}\n${params.nonce}\n${params.body}\n`
  try {
    return createVerify('RSA-SHA256').update(message, 'utf8').verify(publicKey, params.signature, 'base64')
  } catch {
    return false
  }
}

function normalizePemKey(key: string, label: 'PRIVATE KEY' | 'PUBLIC KEY'): string {
  if (key.includes('-----BEGIN')) return key
  const body = key.replace(/\s+/g, '').match(/.{1,64}/g)?.join('\n') ?? ''
  return `-----BEGIN ${label}-----\n${body}\n-----END ${label}-----`
}

/** 支付宝 RSA2 签名（key 为 PEM 私钥内容，不含头尾） */
export function signAlipayParams(params: Record<string, string>, privateKey: string): string {
  const signContent = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== '' && key !== 'sign' && key !== 'sign_type')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&')
  const normalizedKey = normalizePemKey(privateKey, 'PRIVATE KEY')
  return createSign('RSA-SHA256').update(signContent, 'utf8').sign(normalizedKey, 'base64')
}

/** 支付宝异步通知验签：使用支付宝公钥校验 sign */
export function verifyAlipaySign(params: Record<string, string>, publicKey: string): boolean {
  if (!params.sign) return false
  const signContent = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== '' && key !== 'sign' && key !== 'sign_type')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&')
  const normalizedKey = normalizePemKey(publicKey, 'PUBLIC KEY')
  try {
    return createVerify('RSA-SHA256').update(signContent, 'utf8').verify(normalizedKey, params.sign, 'base64')
  } catch {
    return false
  }
}

export function alipayGateway(): string {
  return process.env.ALIPAY_GATEWAY || 'https://openapi.alipay.com/gateway.do'
}

export async function applyAlipayPayment(options: {
  userId: string
  planId: string
  tradeNo: string
  outTradeNo?: string
  paidAt?: string
  months?: number
  amount?: number
}): Promise<{ planId: string; applied: boolean }> {
  const record = await applyPaidPlan({
    userId: options.userId,
    planId: options.planId,
    tradeNo: options.tradeNo,
    outTradeNo: options.outTradeNo,
    months: options.months,
    amount: options.amount ?? 0,
    provider: 'alipay',
    paidAt: options.paidAt,
    tradeSource: 'alipay',
  })
  return record
}

export async function applyWechatPayment(options: {
  userId: string
  planId: string
  tradeNo: string
  outTradeNo?: string
  paidAt?: string
  months?: number
  amount?: number
}): Promise<{ planId: string; applied: boolean }> {
  return applyPaidPlan({
    userId: options.userId,
    planId: options.planId,
    tradeNo: options.tradeNo,
    outTradeNo: options.outTradeNo,
    months: options.months,
    amount: options.amount ?? 0,
    provider: 'wechat',
    paidAt: options.paidAt,
    tradeSource: 'wechat',
  })
}

async function applyPaidPlan(options: {
  userId: string
  planId: string
  tradeNo: string
  outTradeNo?: string
  months?: number
  amount: number
  provider: PaymentProviderId
  paidAt?: string
  tradeSource: 'alipay' | 'wechat'
}): Promise<{ planId: string; applied: boolean }> {
  const markerKey = `${options.tradeSource}:paid:${options.tradeNo}`
  const existing = await db.setting.findUnique({ where: { key: markerKey } })
  if (existing) {
    logger.info('支付宝交易已处理，跳过重复应用', { tradeNo: options.tradeNo })
    await markPaymentOrderPaid({
      outTradeNo: options.outTradeNo,
      tradeNo: options.tradeNo,
      paidAt: options.paidAt,
      userId: options.userId,
    })
    return { planId: options.planId, applied: false }
  }
  const plan = getBillingPlans().find((item) => item.id === options.planId)
  if (!plan) return { planId: options.planId, applied: false }

  const markerValue = JSON.stringify({
    id: markerKey,
    provider: options.provider,
    userId: options.userId,
    planId: plan.id,
    amount: options.amount,
    tradeNo: options.tradeNo,
    outTradeNo: options.outTradeNo,
    status: 'paid',
    createdAt: new Date().toISOString(),
  })
  // 条件写入作为幂等闸门：并发重复回调时只允许一个请求真正开通套餐
  try {
    await db.setting.create({
      data: { key: markerKey, value: markerValue, category: 'payment' },
    })
  } catch (error) {
    const alreadyExists = error instanceof Error && /Unique/i.test(error.message)
    if (!alreadyExists) throw error
    await markPaymentOrderPaid({
      outTradeNo: options.outTradeNo,
      tradeNo: options.tradeNo,
      paidAt: options.paidAt,
      userId: options.userId,
    })
    return { planId: options.planId, applied: false }
  }

  await setUserPlan(options.userId, plan.id)
  const months = Math.max(1, Math.trunc(options.months ?? 1))
  const start = options.paidAt ? new Date(options.paidAt) : new Date()
  const end = new Date(start)
  end.setMonth(end.getMonth() + months)
  await saveSubscription({
    userId: options.userId,
    planId: plan.id,
    stripeCustomerId: '',
    stripeSubscriptionId: options.tradeNo,
    status: 'active',
    currentPeriodEnd: end.toISOString(),
    updatedAt: new Date().toISOString(),
  })
  await markPaymentOrderPaid({
    outTradeNo: options.outTradeNo,
    tradeNo: options.tradeNo,
    paidAt: options.paidAt,
    userId: options.userId,
  })
  void recordFunnelEvent('checkout_completed').catch(() => {})
  return { planId: plan.id, applied: true }
}

/**
 * 到期前提醒：返回 currentPeriodEnd 距 now 不超过 remindDays 天（且未过期）的订阅。
 */
export async function listSubscriptionReminders(
  now: Date = new Date(),
  remindDays: number = Number(process.env.SUBSCRIPTION_REMIND_DAYS || 7)
): Promise<SubscriptionReminder[]> {
  const remindMs = Math.max(0, remindDays) * 24 * 60 * 60 * 1000
  const rows = await db.setting.findMany({
    where: { category: 'subscription', key: { startsWith: SUBSCRIPTION_KEY_PREFIX } },
  })
  const reminders: SubscriptionReminder[] = []
  if (!Array.isArray(rows)) return reminders
  for (const row of rows) {
    let record: SubscriptionRecord
    try {
      record = JSON.parse(row.value) as SubscriptionRecord
    } catch {
      continue
    }
    if (!record?.userId || !record.currentPeriodEnd) continue
    if (record.status !== 'active' && record.status !== 'trialing') continue
    const end = new Date(record.currentPeriodEnd).getTime()
    if (!Number.isFinite(end)) continue
    const diff = end - now.getTime()
    if (diff <= 0 || diff > remindMs) continue
    reminders.push({
      id: `subscription-reminder-${record.userId}-${record.currentPeriodEnd.slice(0, 10)}`,
      userId: record.userId,
      planId: record.planId,
      status: record.status,
      isTrial: record.status === 'trialing',
      cancelAtPeriodEnd: record.cancelAtPeriodEnd === true,
      daysLeft: Math.max(0, Math.ceil(diff / (24 * 60 * 60 * 1000))),
      currentPeriodEnd: record.currentPeriodEnd,
    })
  }
  return reminders
}
