import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getUpgradeHint } from '@/lib/upgrade-hints'

export const dynamic = 'force-dynamic'

// GET /api/billing/upgrade-hint — 当前用户的最高优先级升级提示
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const hint = await getUpgradeHint(session.userId, session.role)
  return NextResponse.json({ hint })
}
