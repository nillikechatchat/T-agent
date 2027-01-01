import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId')
  const query = (req.nextUrl.searchParams.get('q') || '').trim().slice(0, 100)

  if (agentId && !await requireAgentAccess(agentId, session)) {
    return NextResponse.json({ error: '智能体不存在或无权访问' }, { status: 404 })
  }

  // admin 可见所有，普通用户只能看自己的 + 系统默认的（createdBy 为空字符串）
  const createdByFilter = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }

  const conversations = await db.conversation.findMany({
    where: {
      ...(agentId ? { agentId } : {}),
      ...(query
        ? {
            AND: [
              ...(session.role === 'admin' ? [] : [createdByFilter]),
              {
                OR: [
                  { title: { contains: query } },
                  { messages: { some: { content: { contains: query } } } },
                ],
              },
            ],
          }
        : createdByFilter),
    },
    orderBy: [{ pinned: 'desc' }, { updatedAt: 'desc' }],
    include: {
      agent: true,
      _count: { select: { messages: true } },
      messages: {
        orderBy: { createdAt: 'desc' },
        take: 1,
        select: { id: true, role: true, content: true, createdAt: true },
      },
    },
    take: 50,
  })
  return NextResponse.json({ conversations })
}

export async function POST(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const parsed = await readJsonBody<{ agentId?: string; title?: string }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { agentId, title } = body
  if (!agentId) return NextResponse.json({ error: 'agentId 必填' }, { status: 400 })
  if (typeof agentId !== 'string' || !await requireAgentAccess(agentId, session)) {
    return NextResponse.json({ error: '智能体不存在或无权访问' }, { status: 404 })
  }
  if (title !== undefined && (typeof title !== 'string' || title.length > 200)) {
    return NextResponse.json({ error: 'title 必须是长度不超过 200 的字符串' }, { status: 400 })
  }
  const agent = await db.agent.findUnique({ where: { id: agentId }, select: { name: true } })
  if (!agent) return NextResponse.json({ error: '智能体不存在' }, { status: 404 })

  const conversation = await db.conversation.create({
    data: {
      agentId,
      title: title?.trim() || `与 ${agent.name} 的新对话`,
      createdBy: session.userId,
    },
  })
  return NextResponse.json({ conversation })
}
