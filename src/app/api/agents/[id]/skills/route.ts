import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { getAgentSkills, assignSkillToAgent, unassignSkillFromAgent } from '@/lib/skills'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// GET /api/agents/[id]/skills — 返回该 agent 关联的技能
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const agent = await db.agent.findUnique({ where: { id } })
    if (!agent) return NextResponse.json({ error: '未找到 Agent' }, { status: 404 })
    if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到 Agent' }, { status: 404 })

    const skills = await getAgentSkills(id)
    return NextResponse.json({ skills })
  } catch (e) {
    logger.error('智能体技能操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '智能体技能操作失败' }, { status: 500 })
  }
}

// POST /api/agents/[id]/skills — 为 agent 分配技能（支持单条和批量）
// body: { skillId } 或 { skillIds: [...] }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const parsed = await readJsonBody<{ skillId?: unknown; skillIds?: unknown }>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    // 支持单个: { skillId } 或批量: { skillIds: [...] }
    const skillIds: string[] = Array.isArray(body.skillIds)
      ? body.skillIds.filter((item): item is string => typeof item === 'string' && !!item.trim()).slice(0, 50)
      : typeof body.skillId === 'string' && body.skillId.trim()
      ? [body.skillId]
      : []

    if (skillIds.length === 0) {
      return NextResponse.json({ error: 'skillId 或 skillIds 必填' }, { status: 400 })
    }
    if (!await requireAgentWriteAccess(id, session)) {
      return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
    }

    // 校验 agent 与 所有 skills 是否存在
    const agent = await db.agent.findUnique({ where: { id } })
    if (!agent) return NextResponse.json({ error: '未找到 Agent' }, { status: 404 })

    for (const skillId of skillIds) {
      const skill = await db.skill.findUnique({ where: { id: skillId } })
      if (!skill) return NextResponse.json({ error: `技能 ${skillId} 不存在` }, { status: 404 })
    }

    // 逐个分配（assignSkillToAgent 内部使用 upsert，幂等安全）
    for (const skillId of skillIds) {
      await assignSkillToAgent(id, skillId)
    }

    return NextResponse.json({ ok: true, count: skillIds.length })
  } catch (e) {
    logger.error('智能体技能操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '智能体技能操作失败' }, { status: 500 })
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
    const skillId = searchParams.get('skillId')?.trim()

    if (!skillId || skillId.length > 128) {
      return NextResponse.json({ error: 'skillId 查询参数必填' }, { status: 400 })
    }
    if (!await requireAgentWriteAccess(id, session)) {
      return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
    }

    await unassignSkillFromAgent(id, skillId)
    return NextResponse.json({ ok: true })
  } catch (e) {
    logger.error('智能体技能操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '智能体技能操作失败' }, { status: 500 })
  }
}
