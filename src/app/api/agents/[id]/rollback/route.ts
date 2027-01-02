import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// 回滚到指定版本：将智能体配置恢复为该版本快照，并创建当前配置的新快照
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const parsed = await readJsonBody<{ versionId?: string }>(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const { versionId } = parsed.body

  if (!versionId) {
    return NextResponse.json({ error: 'versionId 必填' }, { status: 400 })
  }

  const agent = await db.agent.findUnique({ where: { id } })
  if (!agent) {
    return NextResponse.json({ error: '智能体不存在' }, { status: 404 })
  }
  if (session.role !== 'admin' && agent.createdBy !== session.userId && agent.createdBy !== '') {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }

  const target = await db.agentVersion.findUnique({ where: { id: versionId } })
  if (!target || target.agentId !== id) {
    return NextResponse.json({ error: '版本不存在' }, { status: 404 })
  }

  // 1. 先保存当前配置为版本快照（回滚前快照）
  const current = await db.agent.findUnique({ where: { id } })
  if (!current) {
    return NextResponse.json({ error: '智能体不存在' }, { status: 404 })
  }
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
      note: `回滚前快照 v${newVersionNum}（回滚到 v${target.version}）`,
    },
  })

  // 2. 恢复目标版本配置
  const updated = await db.agent.update({
    where: { id },
    data: {
      name: target.name,
      description: target.description,
      systemPrompt: target.systemPrompt,
      model: target.model,
      temperature: target.temperature,
      capabilities: target.capabilities,
      tags: target.tags,
    },
  })

  return NextResponse.json({
    agent: updated,
    rolledBackTo: { version: target.version, note: target.note, createdAt: target.createdAt },
    newSnapshotVersion: newVersionNum,
  })
}
