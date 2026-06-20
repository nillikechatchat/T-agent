import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const agent = await db.agent.findUnique({
    where: { id },
    include: {
      tasks: { orderBy: { createdAt: 'desc' }, take: 10 },
      conversations: { orderBy: { updatedAt: 'desc' }, take: 10 },
      _count: { select: { tasks: true, conversations: true, runs: true } },
    },
  })
  if (!agent) return NextResponse.json({ error: '未找到' }, { status: 404 })
  return NextResponse.json({ agent })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  const agent = await db.agent.update({
    where: { id },
    data: {
      ...(body.name !== undefined && { name: body.name }),
      ...(body.description !== undefined && { description: body.description }),
      ...(body.type !== undefined && { type: body.type }),
      ...(body.systemPrompt !== undefined && { systemPrompt: body.systemPrompt }),
      ...(body.model !== undefined && { model: body.model }),
      ...(body.temperature !== undefined && { temperature: body.temperature }),
      ...(body.status !== undefined && { status: body.status }),
      ...(body.capabilities !== undefined && { capabilities: body.capabilities }),
      ...(body.tags !== undefined && { tags: body.tags }),
    },
  })
  return NextResponse.json({ agent })
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  await db.agent.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
