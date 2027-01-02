import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { queryAuditLogs } from '@/lib/protocol-stack/audit-log'
import { AUDIT_FAILURE_ACTIONS } from '@/lib/audit-log-csv'
import {
  AUDIT_ACTION_MAX_LENGTH,
  parseBoundedInt,
  parseBoundedText,
  parseDateFilter,
  parseIdFilter,
} from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

// GET - query audit logs
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  const { searchParams } = new URL(req.url)
  const agentId = parseIdFilter(searchParams.get('agentId'))
  const userId = parseIdFilter(searchParams.get('userId'))
  const action = parseBoundedText(searchParams.get('action'), AUDIT_ACTION_MAX_LENGTH)
  const actionPrefix = parseBoundedText(searchParams.get('actionPrefix'), AUDIT_ACTION_MAX_LENGTH)
  const failuresOnly = searchParams.get('failures') === '1'
  const since = parseDateFilter(searchParams.get('since'))
  const until = parseDateFilter(searchParams.get('until'))
  const limit = parseBoundedInt(searchParams.get('limit'), 100, 1, 1000)
  const logs = await queryAuditLogs({
    agentId,
    userId,
    action: action as Parameters<typeof queryAuditLogs>[0]['action'],
    actionPrefix,
    actions: failuresOnly ? AUDIT_FAILURE_ACTIONS : undefined,
    since,
    until,
    limit,
  })
  return NextResponse.json({ logs })
}
