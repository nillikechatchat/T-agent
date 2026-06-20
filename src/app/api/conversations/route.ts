import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const agentId = req.nextUrl.searchParams.get('agentId')
  const conversations = await db.conversation.findMany({
    where: agentId ? { agentId } : undefined,
    orderBy: { updatedAt: 'desc' },
    include: { agent: true, _count: { select: { messages: true } } },
    take: 50,
  })
  return NextResponse.json({ conversations })
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { agentId, title } = body
  if (!agentId) return NextResponse.json({ error: 'agentId 必填' }, { status: 400 })
  const agent = await db.agent.findUnique({ where: { id: agentId } })
  if (!agent) return NextResponse.json({ error: '智能体不存在' }, { status: 404 })

  const conversation = await db.conversation.create({
    data: {
      agentId,
      title: title || `与 ${agent.name} 的新对话`,
    },
  })
  return NextResponse.json({ conversation })
}
