import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { validateAgentInput } from '@/lib/agent-input'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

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

  // admin 可查任何智能体，普通用户只能查自己创建的或系统默认的（createdBy 为空字符串）
  if (session.role !== 'admin' && agent.createdBy !== session.userId && agent.createdBy !== '') {
    return NextResponse.json({ error: '无权查看' }, { status: 403 })
  }

  return NextResponse.json({ agent })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
  const { id } = await params

  // 校验所有权：admin 可改任何智能体，普通用户只能改自己创建的
  const existing = await db.agent.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })
  if (session.role !== 'admin' && existing.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }

  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const validated = validateAgentInput(parsed.body, { partial: true })
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
  const body = validated.value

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
      const newVersionNum = (lastVersion?.version || 0) + 1
      await db.agentVersion.create({
        data: {
          agentId: id,
          version: newVersionNum,
          name: current.name,
          description: current.description,
          systemPrompt: current.systemPrompt,
          model: current.model,
          temperature: current.temperature,
          capabilities: current.capabilities,
          tags: current.tags,
          config: JSON.stringify({ type: current.type, status: current.status }),
          note: body._versionNote || `保存前快照 v${newVersionNum}`,
        },
      })

      // 自动清理：保留最近 20 个版本，删除更早的
      const MAX_VERSIONS = 20
      const allVersions = await db.agentVersion.findMany({
        where: { agentId: id },
        orderBy: { version: 'desc' },
        select: { id: true },
      })
      if (allVersions.length > MAX_VERSIONS) {
        const toDelete = allVersions.slice(MAX_VERSIONS).map((v) => v.id)
        await db.agentVersion.deleteMany({ where: { id: { in: toDelete } } })
      }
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
      ...(body.runtime !== undefined && { runtime: body.runtime }),
      ...(body.runtimeConfig !== undefined && { runtimeConfig: body.runtimeConfig }),
      ...(body.capabilities !== undefined && { capabilities: body.capabilities }),
      ...(body.tags !== undefined && { tags: body.tags }),
    },
  })
  return NextResponse.json({ agent })
  } catch {
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params

  // 校验所有权：admin 可删任何智能体，普通用户只能删自己创建的
  const existing = await db.agent.findUnique({ where: { id } })
  if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })
  if (session.role !== 'admin' && existing.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }

  await db.agent.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
