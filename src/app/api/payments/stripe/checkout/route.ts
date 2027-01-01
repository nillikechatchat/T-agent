import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBillingPlans } from '@/lib/billing'
import { getStripeClient, isPaymentsEnabled } from '@/lib/payments'
import { readJsonBody } from '@/lib/json-body'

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

  const parsed = await readJsonBody<{ planId?: string }>(req)
  if (!parsed.ok) return parsed.response
  const { planId } = parsed.body
  if (!planId) return NextResponse.json({ error: 'planId 必填' }, { status: 400 })

  const plan = getBillingPlans().find((item) => item.id === planId)
  if (!plan) return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  if (plan.stripePurchasable === false || !plan.stripePriceId) {
    return NextResponse.json({ error: '该套餐未配置 Stripe Price ID' }, { status: 400 })
  }

  const appUrl = (process.env.APP_URL || req.nextUrl.origin).replace(/\/$/, '')
  try {
    const checkout = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: plan.stripePriceId, quantity: 1 }],
      success_url: `${appUrl}/?view=settings&billing=success`,
      cancel_url: `${appUrl}/?view=settings&billing=cancel`,
      client_reference_id: session.userId,
      metadata: { userId: session.userId, planId: plan.id },
      subscription_data: {
        metadata: { userId: session.userId, planId: plan.id },
      },
    })
    return NextResponse.json({ url: checkout.url, sessionId: checkout.id })
  } catch (error) {
    return NextResponse.json(
      { error: `创建支付会话失败: ${error instanceof Error ? error.message : '未知错误'}` },
      { status: 500 }
    )
  }
}
