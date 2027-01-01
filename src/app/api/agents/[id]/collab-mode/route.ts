import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getCollabMode, setCollabMode } from '@/lib/collab-mode'
import { CHAT_AUTHORIZATION_MODES, type ChatAuthorizationMode } from '@/lib/chat-execution-policy'
import { requireAgentAccess } from '@/lib/agent-access'

export const dynamic = 'force-dynamic'

const VALID_MODES: readonly ChatAuthorizationMode[] = CHAT_AUTHORIZATION_MODES

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '无权访问该智能体' }, { status: 404 })
  }
  const mode = await getCollabMode(id)
  return NextResponse.json({ mode })
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '无权访问该智能体' }, { status: 404 })
  }
  let body: { mode?: unknown }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }
  const mode = body.mode
  if (typeof mode !== 'string' || !VALID_MODES.includes(mode as ChatAuthorizationMode)) {
    return NextResponse.json({ error: `无效的协作模式，可选值: ${VALID_MODES.join(', ')}` }, { status: 400 })
  }

  await setCollabMode(id, mode as ChatAuthorizationMode)
  return NextResponse.json({ mode })
}
