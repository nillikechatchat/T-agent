import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { deletePersonalConnector, updatePersonalConnector } from '@/lib/personal-connectors'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; connectorId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, connectorId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const connector = await updatePersonalConnector(id, connectorId, {
    name: typeof body.name === 'string' ? body.name : undefined,
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
  })
  if (!connector) return NextResponse.json({ error: '连接器不存在' }, { status: 404 })
  return NextResponse.json({ connector })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; connectorId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, connectorId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const deleted = await deletePersonalConnector(id, connectorId)
  if (!deleted) return NextResponse.json({ error: '连接器不存在' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
