import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { createStripeBillingPortalSession } from '@/lib/payments'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// POST /api/billing/portal — 创建 Stripe 客户门户会话（支付方式、账单与订阅管理）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const appUrl = (process.env.APP_URL || req.nextUrl.origin).replace(/\/$/, '')
  const result = await createStripeBillingPortalSession(session.userId, `${appUrl}/?view=plans`)
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: result.status })
  }

  await recordAudit({
    action: 'billing.portal_opened',
    userId: session.userId,
    resource: `billing:portal:${session.userId}`,
    details: { provider: 'stripe' },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ url: result.url })
}
