import { NextRequest } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response
    if (session.role !== 'admin') return Response.json({ error: '仅管理员可查看技能分配' }, { status: 403 })
    const { id } = await params

    const skill = await db.skill.findUnique({ where: { id } })
    if (!skill) return Response.json({ error: '技能不存在' }, { status: 404 })

    const assignments = await db.agentSkill.findMany({
      where: { skillId: id },
      include: { agent: { select: { id: true, name: true } } },
    })

    const allAgents = await db.agent.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } })

    return Response.json({
      assigned: assignments.map((a) => ({ agentId: a.agentId, agentName: a.agent.name, enabled: a.enabled })),
      allAgents,
    })
  } catch (e) {
    logger.error('技能关联操作失败', { error: e instanceof Error ? e.message : String(e) })
    return Response.json({ error: '技能关联操作失败' }, { status: 500 })
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response
    if (session.role !== 'admin') return Response.json({ error: '仅管理员可修改技能分配' }, { status: 403 })
    const { id } = await params
    const parsed = await readJsonBody<{ agentIds?: unknown }>(req)
    if (!parsed.ok) return parsed.response
    const { agentIds } = parsed.body
    if (!Array.isArray(agentIds) || agentIds.length > 200 ||
      !agentIds.every((agentId) => typeof agentId === 'string' && agentId.length > 0 && agentId.length <= 128)) {
      return Response.json({ error: 'agentIds 必须是有效数组' }, { status: 400 })
    }

    const skill = await db.skill.findUnique({ where: { id } })
    if (!skill) return Response.json({ error: '技能不存在' }, { status: 404 })

    await db.agentSkill.deleteMany({ where: { skillId: id } })

    if (agentIds.length > 0) {
      await db.agentSkill.createMany({
        data: (agentIds as string[]).map((agentId) => ({ agentId, skillId: id, enabled: true })),
      })
    }

    return Response.json({ ok: true, count: (agentIds as string[]).length })
  } catch (e) {
    logger.error('技能关联操作失败', { error: e instanceof Error ? e.message : String(e) })
    return Response.json({ error: '技能关联操作失败' }, { status: 500 })
  }
}
