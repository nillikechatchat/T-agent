import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { queryAuditLogs } from '@/lib/protocol-stack/audit-log'
import { AUDIT_FAILURE_ACTIONS } from '@/lib/audit-log-csv'

export const dynamic = 'force-dynamic'

// GET - query audit logs
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const { searchParams } = new URL(req.url)
  const agentId = searchParams.get('agentId') || undefined
  const userId = searchParams.get('userId') || undefined
  const action = (searchParams.get('action') || undefined) as string | undefined
  const actionPrefix = searchParams.get('actionPrefix') || undefined
  const failuresOnly = searchParams.get('failures') === '1'
  const since = searchParams.get('since') ? new Date(searchParams.get('since')!) : undefined
  const until = searchParams.get('until') ? new Date(searchParams.get('until')!) : undefined
  const limit = searchParams.get('limit') ? parseInt(searchParams.get('limit')!) : 100
  const logs = await queryAuditLogs({
    agentId,
    userId,
    action: action as any,
    actionPrefix,
    actions: failuresOnly ? AUDIT_FAILURE_ACTIONS : undefined,
    since: since && !Number.isNaN(since.getTime()) ? since : undefined,
    until: until && !Number.isNaN(until.getTime()) ? until : undefined,
    limit: Number.isFinite(limit) ? limit : 100,
  })
  return NextResponse.json({ logs })
}
