import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import {
  calculatePromoDiscount,
} from '@/lib/promo-codes'
import {
  getBillingPlans,
} from '@/lib/billing'
import {
  listUserPromoRedemptions,
  redeemPromoCode,
  validatePromoCode,
} from '@/lib/promo-codes'
import { readJsonBody } from '@/lib/json-body'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { isValidRedeemCode, normalizeRedeemCode } from '@/lib/billing-code-input'

export const dynamic = 'force-dynamic'

// GET /api/billing/promo — 当前用户的兑换记录
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const redemptions = await listUserPromoRedemptions(session.userId)
  return NextResponse.json({ redemptions })
}

// POST /api/billing/promo — 校验或兑换优惠码
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const parsed = await readJsonBody<{ code?: string; planId?: string; redeem?: boolean }>(req)
  if (!parsed.ok) return parsed.response
  const { code, planId, redeem } = parsed.body
  if (!isValidRedeemCode(code)) {
    return NextResponse.json({ error: '优惠码必填' }, { status: 400 })
  }
  if (planId !== undefined && (typeof planId !== 'string' || !getBillingPlans().some((plan) => plan.id === planId))) {
    return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  }
  const options = { code: normalizeRedeemCode(code), userId: session.userId, planId }
  if (!redeem) {
    const checked = await validatePromoCode(options)
    if (!checked.ok) return NextResponse.json({ error: checked.reason }, { status: 400 })
    const amount = getBillingPlans().find((plan) => plan.id === (planId || checked.record.planId))?.priceCny ?? 0
    return NextResponse.json({
      ok: true,
      promo: checked.record,
      discount: calculatePromoDiscount(checked.record, amount),
    })
  }
  const result = await redeemPromoCode(options)
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 400 })
  await recordAudit({
    action: 'billing.promo_redeemed',
    userId: session.userId,
    resource: `promo:${result.record.code}`,
    details: { planId: planId || result.record.planId || null, type: result.record.type, value: result.record.value },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, promo: result.record, redemption: result.redemption })
}
