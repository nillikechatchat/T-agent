import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId')

  // admin 可见所有，普通用户只能看自己的 + 系统默认的（createdBy 为空字符串）
  const createdByFilter = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }

  const conversations = await db.conversation.findMany({
    where: {
      ...(agentId ? { agentId } : {}),
      ...createdByFilter,
    },
    orderBy: { updatedAt: 'desc' },
    include: { agent: true, _count: { select: { messages: true } } },
    take: 50,
  })
  return NextResponse.json({ conversations })
}

export async function POST(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const body = await req.json()
  const { agentId, title } = body
  if (!agentId) return NextResponse.json({ error: 'agentId 必填' }, { status: 400 })
  const agent = await db.agent.findUnique({ where: { id: agentId } })
  if (!agent) return NextResponse.json({ error: '智能体不存在' }, { status: 404 })

  const conversation = await db.conversation.create({
    data: {
      agentId,
      title: title || `与 ${agent.name} 的新对话`,
      createdBy: session.userId,
    },
  })
  return NextResponse.json({ conversation })
}
