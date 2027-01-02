import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import {
  deletePersonalPushChannel,
  resolveAgentPushOwner,
  updatePersonalPushChannel,
} from '@/lib/personal-push'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; channelId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, channelId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const ownerId = await resolveAgentPushOwner(id)
  if (!ownerId) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const channel = await updatePersonalPushChannel(ownerId, channelId, {
    name: typeof body.name === 'string' ? body.name : undefined,
    enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
    events: body.events,
  })
  if (!channel) return NextResponse.json({ error: '推送通道不存在' }, { status: 404 })
  return NextResponse.json({ channel })
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; channelId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, channelId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const ownerId = await resolveAgentPushOwner(id)
  if (!ownerId) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const deleted = await deletePersonalPushChannel(ownerId, channelId)
  if (!deleted) return NextResponse.json({ error: '推送通道不存在' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
