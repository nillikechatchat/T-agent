import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { reactivateSubscription } from '@/lib/payments'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// POST /api/billing/reactivate — 周期结束前恢复自动续费
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const result = await reactivateSubscription(session.userId)
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 409 })
  }
  await recordAudit({
    action: 'billing.subscription_reactivated',
    userId: session.userId,
    resource: `billing:subscription:${session.userId}`,
    details: { currentPeriodEnd: result.currentPeriodEnd, stripeSynced: result.stripeSynced },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({
    ok: true,
    currentPeriodEnd: result.currentPeriodEnd,
    cancelAtPeriodEnd: false,
    stripeSynced: result.stripeSynced,
  })
}
