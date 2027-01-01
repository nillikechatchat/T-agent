import { NextResponse } from 'next/server'
import { getBillingPlans, getDefaultBillingPlan } from '@/lib/billing'
import { STARTER_PREVIEW_PLAN, toPublicPlans } from '@/lib/public-pricing'

export const dynamic = 'force-dynamic'

// GET /api/public/plans — 公开套餐定价（无需登录）
export async function GET() {
  const plans = getBillingPlans()
  const defaultPlan = getDefaultBillingPlan()
  return NextResponse.json({
    plans: toPublicPlans(plans, { defaultPlanId: defaultPlan?.id ?? null }),
    defaultPlanId: defaultPlan?.id ?? (plans.length === 0 ? STARTER_PREVIEW_PLAN.id : null),
    registrationEnabled: process.env.ALLOW_SELF_REGISTRATION === 'true',
    requiresInvite: process.env.REGISTRATION_REQUIRE_INVITE !== 'false',
  })
}
