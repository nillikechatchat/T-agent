import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  createPersonalPushChannel,
  listPersonalPushChannels,
  resolveAgentPushOwner,
} from '@/lib/personal-push'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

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
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  try {
    const created = await createPersonalPushChannel(ownerId, {
      name: typeof body.name === 'string' ? body.name : '',
      url: typeof body.url === 'string' ? body.url : '',
      events: body.events,
    })
    return NextResponse.json(created, { status: 201 })
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    const safeMessage = /^(推送|频道|Webhook|URL|地址|名称)/.test(message)
      ? message
      : '创建推送频道失败，请检查输入'
    return NextResponse.json({ error: safeMessage }, { status: 400 })
  }
}
