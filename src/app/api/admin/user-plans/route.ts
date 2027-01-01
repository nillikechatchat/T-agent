import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { BILLING_PLAN_PREF_KEY, getBillingPlans } from '@/lib/billing'

export const dynamic = 'force-dynamic'

// GET /api/admin/user-plans — 管理员读取所有用户的当前套餐
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  const plans = getBillingPlans()
  const validIds = new Set(plans.map((plan) => plan.id))
  const [users, preferences] = await Promise.all([
    db.user.findMany({ select: { id: true }, orderBy: { createdAt: 'asc' } }),
    db.userPreference.findMany({
      where: { key: BILLING_PLAN_PREF_KEY },
      select: { userId: true, value: true },
    }),
  ])

  const planByUser = new Map<string, string>()
  for (const pref of preferences) {
    let planId = ''
    try {
      const parsed = JSON.parse(pref.value)
      planId = typeof parsed === 'string' ? parsed : ''
    } catch {
      planId = pref.value
    }
    if (validIds.has(planId)) planByUser.set(pref.userId, planId)
  }

  const result: Record<string, string> = {}
  for (const user of users) {
    result[user.id] = planByUser.get(user.id) || plans[0]?.id || ''
  }
  return NextResponse.json({ plans: result })
}
