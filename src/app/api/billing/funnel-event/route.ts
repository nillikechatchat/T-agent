import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { isClientFunnelKind, recordFunnelEvent } from '@/lib/funnel-events'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

// POST /api/billing/funnel-event — 客户端漏斗事件上报（曝光/点击/查看套餐）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const limited = await rateLimit(`funnel:${session.userId}`, { max: 60, windowMs: 60_000 })
  if (limited) return limited

  const parsed = await readJsonBody<{ kind?: string }>(req)
  if (!parsed.ok) return parsed.response
  if (!isClientFunnelKind(parsed.body.kind)) {
    return NextResponse.json({ error: 'kind 不合法' }, { status: 400 })
  }
  const recorded = await recordFunnelEvent(parsed.body.kind)
  return NextResponse.json({ ok: true, recorded })
}
