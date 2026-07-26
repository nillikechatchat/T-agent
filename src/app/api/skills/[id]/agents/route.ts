import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireSession(req)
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
    return Response.json({ error: (e as Error).message }, { status: 500 })
  }
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireSession(req)
    const { id } = await params
    const body = await req.json()
    const { agentIds } = body as { agentIds: string[] }

    const skill = await db.skill.findUnique({ where: { id } })
    if (!skill) return Response.json({ error: '技能不存在' }, { status: 404 })

    await db.agentSkill.deleteMany({ where: { skillId: id } })

    if (agentIds.length > 0) {
      await db.agentSkill.createMany({
        data: agentIds.map((agentId) => ({ agentId, skillId: id, enabled: true })),
      })
    }

    return Response.json({ ok: true, count: agentIds.length })
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 })
  }
}
