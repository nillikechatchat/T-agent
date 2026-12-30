import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { syncPersonalConnector } from '@/lib/personal-connectors'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; connectorId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, connectorId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const connector = await db.personalConnector.findFirst({
    where: { id: connectorId, agentId: id },
    select: { id: true },
  })
  if (!connector) return NextResponse.json({ error: '连接器不存在' }, { status: 404 })
  const result = await syncPersonalConnector(connectorId)
  return NextResponse.json(result)
}
