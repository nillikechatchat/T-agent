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

  // 配置字段变更时，先保存当前配置为版本快照
  const configFields = ['name', 'description', 'systemPrompt', 'model', 'temperature', 'capabilities', 'tags']
  const hasConfigChange = configFields.some((f) => body[f] !== undefined)

  if (hasConfigChange) {
    const current = await db.agent.findUnique({ where: { id } })
    if (current) {
      const lastVersion = await db.agentVersion.findFirst({
        where: { agentId: id },
        orderBy: { version: 'desc' },
        select: { version: true },
      })
      await db.agentVersion.create({
        data: {
          agentId: id,
          version: (lastVersion?.version || 0) + 1,
          name: current.name,
          description: current.description,
          systemPrompt: current.systemPrompt,
          model: current.model,
          temperature: current.temperature,
          capabilities: current.capabilities,
          tags: current.tags,
          config: JSON.stringify({ type: current.type, status: current.status }),
          note: body._versionNote || `保存前快照 v${(lastVersion?.version || 0) + 1}`,
        },
      })
    }
  }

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
