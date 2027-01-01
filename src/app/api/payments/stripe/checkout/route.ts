import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBillingPlans } from '@/lib/billing'
import { getStripeClient, isPaymentsEnabled } from '@/lib/payments'
import { getPromoCode, isPromoUsable, isStripeNativePromo } from '@/lib/promo-codes'
import { recordFunnelEvent } from '@/lib/funnel-events'
import { readJsonBody } from '@/lib/json-body'
import { logger } from '@/lib/logger'

export const dynamic = 'force-dynamic'

// POST /api/payments/stripe/checkout — 创建 Stripe Checkout 会话
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  if (!isPaymentsEnabled()) {
    return NextResponse.json({ error: '未配置支付渠道（STRIPE_SECRET_KEY）' }, { status: 503 })
  }
  const stripe = await getStripeClient()
  if (!stripe) {
    return NextResponse.json({ error: '支付渠道初始化失败' }, { status: 503 })
  }

  const parsed = await readJsonBody<{ planId?: string; promoCode?: string }>(req)
  if (!parsed.ok) return parsed.response
  const { planId, promoCode } = parsed.body
  if (!planId) return NextResponse.json({ error: 'planId 必填' }, { status: 400 })

  const plan = getBillingPlans().find((item) => item.id === planId)
  if (!plan) return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  if (plan.stripePurchasable === false || !plan.stripePriceId) {
    return NextResponse.json({ error: '该套餐未配置 Stripe Price ID' }, { status: 400 })
  }

  const appUrl = (process.env.APP_URL || req.nextUrl.origin).replace(/\/$/, '')
  try {
    let discounts: Array<{ coupon: string }> | undefined
    if (promoCode && typeof promoCode === 'string' && promoCode.trim()) {
      const promo = await getPromoCode(promoCode)
      if (!promo) {
        return NextResponse.json({ error: '优惠码不存在' }, { status: 400 })
      }
      const usable = isPromoUsable(promo, { planId: plan.id, userId: session.userId })
      if (!usable.ok) {
        return NextResponse.json({ error: usable.reason || '优惠码不可用' }, { status: 400 })
      }
      if (!isStripeNativePromo(promo)) {
        return NextResponse.json({ error: '该优惠码需在结算前由管理员调整套餐价格' }, { status: 400 })
      }
      const coupon = await stripe.coupons.create(
        promo.type === 'percent'
          ? {
              percent_off: Math.trunc(promo.value),
              duration: 'once',
              name: `T-agent promo ${promo.code}`,
            }
          : {
              amount_off: Math.round(promo.value * 100),
              currency: 'cny',
              duration: 'once',
              name: `T-agent promo ${promo.code}`,
            }
      )
      discounts = [{ coupon: coupon.id }]
    }
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: plan.stripePriceId, quantity: 1 }],
      success_url: `${appUrl}/?view=plans&billing=success`,
      cancel_url: `${appUrl}/?view=plans&billing=cancel`,
      client_reference_id: session.userId,
      metadata: {
        userId: session.userId,
        planId: plan.id,
        ...(promoCode && typeof promoCode === 'string' && promoCode.trim()
          ? { promoCode: promoCode.trim().toUpperCase() }
          : {}),
      },
      subscription_data: {
        metadata: { userId: session.userId, planId: plan.id },
      },
      ...(discounts ? { discounts } : {}),
    })
    void recordFunnelEvent('checkout_started').catch(() => {})
    return NextResponse.json({ url: checkout.url, sessionId: checkout.id })
  } catch (error) {
    logger.error('创建支付会话失败', { userId: session.userId, planId, error: error instanceof Error ? error.message : String(error) })
    return NextResponse.json(
      { error: '创建支付会话失败，请稍后重试' },
      { status: 500 }
    )
  }
}
