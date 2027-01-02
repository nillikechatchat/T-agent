import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { listPendingHitlApprovals } from '@/lib/hitl-pending'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId') || undefined
  const conversationId = req.nextUrl.searchParams.get('conversationId') || undefined

  try {
    const snapshots = await listPendingHitlApprovals({
      userId: session.userId,
      role: session.role,
      agentId,
      conversationId,
      limit: 50,
    })
    return NextResponse.json({ snapshots })
  } catch (e) {
    logger.error('获取待审批列表失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取待审批列表失败' }, { status: 500 })
  }
}
