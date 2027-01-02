import { NextRequest, NextResponse } from 'next/server'
import {
  getStripeClient,
  applySubscriptionStatus,
  clearBillingAlerts,
  findSubscriptionByStripeReference,
  isPaymentsEnabled,
  recordStripePayment,
  recordStripePaymentFailure,
  getSubscription,
} from '@/lib/payments'
import { applyPromoUsage } from '@/lib/promo-codes'
import { recordFunnelEvent } from '@/lib/funnel-events'
import { getBillingPlans } from '@/lib/billing'
import { createNamedLogger } from '@/lib/logger'
import { readWebhookBody } from '@/lib/webhook-body'
import { normalizeBillingUserId, userExists } from '@/lib/billing-user'

export const dynamic = 'force-dynamic'

const logger = createNamedLogger('stripe-webhook')

function objectId(value: unknown): string | undefined {
  if (!value) return undefined
  if (typeof value === 'string') return value
  if (typeof value === 'object' && 'id' in value && typeof (value as { id?: unknown }).id === 'string') {
    return (value as { id: string }).id
  }
  return undefined
}

function toIsoDate(seconds: unknown): string | null {
  return typeof seconds === 'number' && Number.isFinite(seconds)
    ? new Date(seconds * 1000).toISOString()
    : null
}

interface StripeInvoiceLike {
  id?: string
  customer?: unknown
  subscription?: unknown
  amount_due?: number | null
  metadata?: Record<string, string> | null
  subscription_details?: {
    subscription?: unknown
    metadata?: Record<string, string> | null
  } | null
  parent?: {
    subscription_details?: {
      subscription?: unknown
      metadata?: Record<string, string> | null
    } | null
  } | null
  lines?: {
    data?: Array<{ metadata?: Record<string, string> | null }>
  } | null
}

async function resolveInvoiceOwner(invoice: StripeInvoiceLike): Promise<{
  userId: string
  subscriptionId?: string
  customerId?: string
}> {
  const subscriptionId =
    objectId(invoice.subscription) ||
    objectId(invoice.subscription_details?.subscription) ||
    objectId(invoice.parent?.subscription_details?.subscription)
  const customerId = objectId(invoice.customer)
  let userId =
    invoice.metadata?.userId ||
    invoice.subscription_details?.metadata?.userId ||
    invoice.parent?.subscription_details?.metadata?.userId ||
    ''
  if (!userId) {
    const lineWithUser = invoice.lines?.data?.find((line) => line.metadata?.userId)
    userId = lineWithUser?.metadata?.userId || ''
  }
  let resolvedSubscriptionId = subscriptionId
  if (!userId) {
    const reference = await findSubscriptionByStripeReference({ customerId, subscriptionId })
    if (reference) {
      userId = reference.userId
      resolvedSubscriptionId ||= reference.record.stripeSubscriptionId || undefined
    }
  }
  return { userId, subscriptionId: resolvedSubscriptionId, customerId }
}

// POST /api/payments/stripe/webhook — Stripe 订阅事件回调（验签）
export async function POST(req: NextRequest) {
  if (!isPaymentsEnabled()) {
    return NextResponse.json({ error: '支付渠道未启用' }, { status: 503 })
  }
  const stripe = await getStripeClient()
  const secret = process.env.STRIPE_WEBHOOK_SECRET
  const signature = req.headers.get('stripe-signature')
  if (!stripe || !secret || !signature) {
    return NextResponse.json({ error: '缺少 Webhook 配置或签名' }, { status: 400 })
  }

  const raw = await readWebhookBody(req)
  if (!raw.ok) return raw.response
  const payload = raw.payload
  let event
  try {
    event = stripe.webhooks.constructEvent(payload, signature, secret)
  } catch (error) {
    logger.warn('Stripe Webhook 验签失败', { error: error instanceof Error ? error.message : String(error) })
    return NextResponse.json({ error: '签名校验失败' }, { status: 400 })
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as {
          id?: string | null
          client_reference_id?: string | null
          customer?: string | null
          subscription?: string | null
          payment_intent?: unknown
          amount_total?: number | null
          metadata?: Record<string, string> | null
        }
        const userId = normalizeBillingUserId(session.metadata?.userId || session.client_reference_id) || ''
        const planId = session.metadata?.planId
        if (userId) {
            if (!await userExists(userId)) {
              logger.warn('跳过不存在用户的 Stripe checkout 事件', { userId })
              break
            }
            // Stripe 会重放 Webhook 或乱序投递：若该订阅已在 Stripe 端取消/失效，不能用旧 checkout 事件重新激活套餐
            const subscriptionId = session.subscription || ''
            const currentSubscription = subscriptionId ? await getSubscription(userId) : null
            if (
              currentSubscription?.stripeSubscriptionId === subscriptionId &&
              currentSubscription.status &&
              !['active', 'trialing'].includes(currentSubscription.status)
            ) {
              logger.warn('跳过已失效订阅的 checkout 重放事件', {
                subscriptionId,
                currentStatus: currentSubscription.status,
              })
              break
            }
          const plan = planId ? getBillingPlans().find((item) => item.id === planId) : null
          await applySubscriptionStatus({
            userId,
            planId,
            status: 'active',
            stripeCustomerId: session.customer || '',
              stripeSubscriptionId: subscriptionId,
          })
          await recordStripePayment({
            userId,
            planId: planId || '',
              tradeNo: subscriptionId || session.id || '',
            amount: typeof session.amount_total === 'number' && session.amount_total > 0
              ? session.amount_total / 100
              : (plan?.priceCny ?? 0),
            paymentIntentId: objectId(session.payment_intent),
          })
          await clearBillingAlerts(userId, subscriptionId || undefined)
          void recordFunnelEvent('checkout_completed').catch(() => {})
          const promoCode = session.metadata?.promoCode
          if (promoCode) {
            try {
              await applyPromoUsage({ code: promoCode, userId, planId })
            } catch (error) {
              logger.warn('优惠码核销失败', {
                promoCode,
                userId,
                error: error instanceof Error ? error.message : String(error),
              })
            }
          }
        }
        break
      }
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const sub = event.data.object as {
          id?: string
          customer?: string
          status?: string
          metadata?: Record<string, string> | null
          current_period_end?: number
          cancel_at_period_end?: boolean
          canceled_at?: number | null
          items?: { data?: Array<{ price?: { id?: string }; current_period_end?: number }> }
        }
        const userId = normalizeBillingUserId(sub.metadata?.userId) || ''
        const planId = sub.metadata?.planId
        const priceId = sub.items?.data?.[0]?.price?.id
        const status = event.type === 'customer.subscription.deleted' ? 'canceled' : (sub.status || 'canceled')
        if (userId) {
          if (!await userExists(userId)) {
            logger.warn('跳过不存在用户的 Stripe 订阅事件', { userId, eventType: event.type, subscriptionId: sub.id })
            break
          }
          await applySubscriptionStatus({
            userId,
            planId,
            priceId,
            status,
            stripeCustomerId: sub.customer || '',
            stripeSubscriptionId: sub.id || '',
            currentPeriodEnd: toIsoDate(sub.current_period_end ?? sub.items?.data?.[0]?.current_period_end),
            cancelAtPeriodEnd: Boolean(sub.cancel_at_period_end),
            canceledAt: toIsoDate(sub.canceled_at),
          })
          if (status === 'active' || status === 'trialing') {
            await clearBillingAlerts(userId, sub.id || undefined)
          }
        } else {
          logger.warn('订阅事件缺少 userId 元数据，跳过处理', { eventType: event.type, subscriptionId: sub.id })
        }
        break
      }
      case 'invoice.payment_failed': {
        const invoice = event.data.object as StripeInvoiceLike
        const owner = await resolveInvoiceOwner(invoice)
        logger.warn('Stripe 发票支付失败', {
          invoiceId: invoice.id,
          customer: owner.customerId,
          subscription: owner.subscriptionId,
          userId: owner.userId || undefined,
        })
        if (!owner.userId || !await userExists(owner.userId)) break
        await recordStripePaymentFailure({
          userId: owner.userId,
          subscriptionId: owner.subscriptionId,
          invoiceId: invoice.id,
          amount: typeof invoice.amount_due === 'number' && invoice.amount_due >= 0
            ? invoice.amount_due / 100
            : undefined,
        })
        break
      }
      case 'invoice.payment_succeeded':
      case 'invoice.paid': {
        const invoice = event.data.object as StripeInvoiceLike
        const owner = await resolveInvoiceOwner(invoice)
        if (owner.userId && await userExists(owner.userId)) {
          await clearBillingAlerts(owner.userId, owner.subscriptionId)
        }
        break
      }
      default:
        break
    }
  } catch (error) {
    logger.error('Stripe Webhook 处理失败', { eventType: event.type, error: error instanceof Error ? error.message : String(error) })
    return NextResponse.json({ error: '事件处理失败' }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}
