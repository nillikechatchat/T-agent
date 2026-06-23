import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { getAgentSkills, assignSkillToAgent, unassignSkillFromAgent } from '@/lib/skills'

export const dynamic = 'force-dynamic'

// GET /api/agents/[id]/skills — 返回该 agent 关联的技能
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const agent = await db.agent.findUnique({ where: { id } })
    if (!agent) return NextResponse.json({ error: '未找到 Agent' }, { status: 404 })

    const skills = await getAgentSkills(id)
    return NextResponse.json({ skills })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// POST /api/agents/[id]/skills — 为 agent 分配技能
// body: { skillId }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const body = await req.json()
    const { skillId } = body as { skillId?: string }

    if (!skillId) {
      return NextResponse.json({ error: 'skillId 必填' }, { status: 400 })
    }

    // 校验 agent 与 skill 是否存在
    const [agent, skill] = await Promise.all([
      db.agent.findUnique({ where: { id } }),
      db.skill.findUnique({ where: { id: skillId } }),
    ])
    if (!agent) return NextResponse.json({ error: '未找到 Agent' }, { status: 404 })
    if (!skill) return NextResponse.json({ error: '未找到技能' }, { status: 404 })

    await assignSkillToAgent(id, skillId)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// DELETE /api/agents/[id]/skills — 取消分配技能
// query: ?skillId=xxx
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const { searchParams } = new URL(req.url)
    const skillId = searchParams.get('skillId')

    if (!skillId) {
      return NextResponse.json({ error: 'skillId 查询参数必填' }, { status: 400 })
    }

    await unassignSkillFromAgent(id, skillId)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
