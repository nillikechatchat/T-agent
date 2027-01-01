import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { checkUsageQuota } from '@/lib/usage-quota'

export const dynamic = 'force-dynamic'

// GET /api/usage/quota — 当前用户的当日用量与配额状态
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const result = await checkUsageQuota(session.userId, session.role)
  if (!result.ok) {
    return NextResponse.json(
      { error: result.message, quota: result.status, exceeded: true },
      { status: 429 }
    )
  }
  return NextResponse.json({ quota: result.status, exceeded: false })
}
