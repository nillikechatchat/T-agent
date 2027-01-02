import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { queryAuditLogs } from '@/lib/protocol-stack/audit-log'
import { AUDIT_FAILURE_ACTIONS, auditLogsToCsv } from '@/lib/audit-log-csv'
import {
  AUDIT_ACTION_MAX_LENGTH,
  parseBoundedInt,
  parseBoundedText,
  parseDateFilter,
  parseIdFilter,
} from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

// GET /api/audit-logs/export — 管理员导出审计日志 CSV（最多 5000 条）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const { searchParams } = new URL(req.url)
  const limit = parseBoundedInt(searchParams.get('limit'), 5000, 1, 5000)
  const logs = await queryAuditLogs({
    agentId: parseIdFilter(searchParams.get('agentId')),
    userId: parseIdFilter(searchParams.get('userId')),
    action: parseBoundedText(searchParams.get('action'), AUDIT_ACTION_MAX_LENGTH) as Parameters<typeof queryAuditLogs>[0]['action'],
    actionPrefix: parseBoundedText(searchParams.get('actionPrefix'), AUDIT_ACTION_MAX_LENGTH),
    actions: searchParams.get('failures') === '1' ? AUDIT_FAILURE_ACTIONS : undefined,
    since: parseDateFilter(searchParams.get('since')),
    until: parseDateFilter(searchParams.get('until')),
    limit,
    maxLimit: 5000,
  })
  const csv = auditLogsToCsv(logs)
  const today = new Date().toISOString().slice(0, 10)
  return new NextResponse(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="t-agent-audit-logs-${today}.csv"`,
      'Cache-Control': 'no-store',
    },
  })
}
