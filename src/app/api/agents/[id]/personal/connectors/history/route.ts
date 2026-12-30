import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import {
  resolveAgentConnectorSyncHistory,
  resolveAgentConnectorSyncHistoryArchive,
} from '@/lib/personal-connector-history'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const search = req.nextUrl.searchParams
  const rawLimit = Number(search.get('limit') || 20)
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.floor(rawLimit))) : 20
  const connectorId = search.get('connectorId') || undefined
  const archived = search.get('archived') === '1' || search.get('archived') === 'true'
  const entries = archived
    ? await resolveAgentConnectorSyncHistoryArchive(id, { limit, connectorId })
    : await resolveAgentConnectorSyncHistory(id, { limit, connectorId })
  return NextResponse.json({ entries })
}
