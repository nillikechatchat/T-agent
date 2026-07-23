import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { queryAuditLogs } from '@/lib/protocol-stack/audit-log'

export const dynamic = 'force-dynamic'

// GET - query audit logs
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const { searchParams } = new URL(req.url)
  const agentId = searchParams.get('agentId') || undefined
  const userId = searchParams.get('userId') || undefined
  const action = searchParams.get('action') as string | undefined
  const since = searchParams.get('since') ? new Date(searchParams.get('since')!) : undefined
  const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!) : 100
  const logs = await queryAuditLogs({ agentId, userId, action: action as any, since, limit })
  return NextResponse.json({ logs })
}
