import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getBillingPlans } from '@/lib/billing'
import { startPlanTrial } from '@/lib/payments'
import { readJsonBody } from '@/lib/json-body'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// POST /api/billing/trial — 开启套餐试用（每个账号一次）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody<{ planId?: string }>(req)
  if (!parsed.ok) return parsed.response
  const { planId } = parsed.body
  if (!planId || typeof planId !== 'string') return NextResponse.json({ error: 'planId 必填' }, { status: 400 })
  const plan = getBillingPlans().find((item) => item.id === planId)
  if (!plan) {
    return NextResponse.json({ error: `未知套餐: ${planId}` }, { status: 400 })
  }
  if ((plan.trialDays ?? 0) <= 0) {
    return NextResponse.json({ error: '该套餐不支持试用' }, { status: 400 })
  }

  const result = await startPlanTrial(session.userId, planId)
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: result.reason === '套餐不存在' ? 404 : 409 })
  }
  await recordAudit({
    action: 'billing.trial_started',
    userId: session.userId,
    resource: `billing:trial:${planId}`,
    details: { planId, trialEndsAt: result.trialEndsAt },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, planId, trialEndsAt: result.trialEndsAt })
}
