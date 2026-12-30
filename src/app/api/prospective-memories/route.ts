import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import {
  registerIntention,
  cancelIntention,
  fireIntention,
} from '@/lib/prospective-memory'

export const dynamic = 'force-dynamic'

// GET /api/prospective-memories?agentId=&status=
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId')
  const status = req.nextUrl.searchParams.get('status')

  const createdByFilter = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }

  const items = await db.prospectiveMemory.findMany({
    where: {
      ...(agentId ? { agentId } : {}),
      ...(status ? { status } : {}),
      ...createdByFilter,
    },
    orderBy: { createdAt: 'desc' },
    take: 100,
  })
  return NextResponse.json({ items })
}

// POST /api/prospective-memories — 登记延迟意图
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const body = await req.json().catch(() => null)
  if (!body?.agentId || !body?.intention) {
    return NextResponse.json({ error: 'agentId 与 intention 为必填' }, { status: 400 })
  }
  try {
    if (!await requireAgentAccess(String(body.agentId), session)) {
      return NextResponse.json({ error: '无权使用该智能体' }, { status: 403 })
    }
    const record = await registerIntention({
      agentId: String(body.agentId),
      intention: String(body.intention),
      conversationId: body.conversationId ? String(body.conversationId) : undefined,
      triggerType: body.triggerType ?? 'time',
      triggerAt: body.triggerAt ? new Date(body.triggerAt) : undefined,
      contextTags: Array.isArray(body.contextTags) ? body.contextTags.map(String) : undefined,
      importance: typeof body.importance === 'number' ? body.importance : undefined,
      source: body.source ?? 'manual',
      createdBy: session.userId,
    })
    return NextResponse.json(record, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 400 })
  }
}

// PATCH /api/prospective-memories — { id, action: 'cancel' | 'fire' }
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const body = await req.json().catch(() => null)
  if (!body?.id || !['cancel', 'fire'].includes(body?.action)) {
    return NextResponse.json({ error: 'id 与 action（cancel/fire）为必填' }, { status: 400 })
  }
  const record = await db.prospectiveMemory.findUnique({ where: { id: body.id } })
  if (!record) return NextResponse.json({ error: '意图不存在' }, { status: 404 })
  if (session.role !== 'admin' && record.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权限操作该意图' }, { status: 403 })
  }
  if (!await requireAgentAccess(record.agentId, session)) {
    return NextResponse.json({ error: '无权操作该智能体的意图' }, { status: 403 })
  }

  if (body.action === 'cancel') {
    await cancelIntention(body.id)
    return NextResponse.json({ success: true })
  }
  const result = await fireIntention(body.id, { respectQuietHours: false })
  return NextResponse.json(result, { status: result.success ? 200 : 400 })
}
