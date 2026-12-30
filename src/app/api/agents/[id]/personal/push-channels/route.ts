import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  createPersonalPushChannel,
  listPersonalPushChannels,
  resolveAgentPushOwner,
} from '@/lib/personal-push'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const ownerId = await resolveAgentPushOwner(id)
  if (!ownerId) return NextResponse.json({ channels: [] })
  return NextResponse.json({ channels: await listPersonalPushChannels(ownerId) })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const ownerId = await resolveAgentPushOwner(id)
  if (!ownerId) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const body = await req.json().catch(() => ({})) as Record<string, unknown>
  try {
    const created = await createPersonalPushChannel(ownerId, {
      name: typeof body.name === 'string' ? body.name : '',
      url: typeof body.url === 'string' ? body.url : '',
      events: body.events,
    })
    return NextResponse.json(created, { status: 201 })
  } catch (error) {
    return NextResponse.json({ error: (error as Error).message }, { status: 400 })
  }
}
