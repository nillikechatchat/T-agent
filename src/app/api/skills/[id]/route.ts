import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { updateSkill, deleteSkill, rowToSkill, type SkillInput } from '@/lib/skills'
import { validateSkillInput } from '@/lib/skill-input'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// GET /api/skills/[id] — 返回单个技能详情（使用 rowToSkill 保证 tags/tools 格式一致）
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params

  try {
    const skill = await db.skill.findUnique({ where: { id } })
    if (!skill) return NextResponse.json({ error: '未找到' }, { status: 404 })
    return NextResponse.json({ skill: rowToSkill(skill) })
  } catch (e) {
    logger.error('获取技能详情失败', { userId: session.userId, skillId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取技能详情失败' }, { status: 500 })
  }
}

// PATCH /api/skills/[id] — 更新技能
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可修改全局技能' }, { status: 403 })
  }
  const { id } = await params

  try {
    const parsed = await readJsonBody<unknown>(req)
    if (!parsed.ok) return parsed.response
    const validated = validateSkillInput(parsed.body)
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })

    const existing = await db.skill.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })

    const skill = await updateSkill(id, validated.value as SkillInput)
    return NextResponse.json({ skill })
  } catch (e) {
    logger.error('更新技能失败', { userId: session.userId, skillId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '更新技能失败' }, { status: 500 })
  }
}

// DELETE /api/skills/[id] — 删除技能（内置技能不允许删除）
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可删除全局技能' }, { status: 403 })
  }
  const { id } = await params

  try {
    await deleteSkill(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    const msg = (e as Error).message
    // 内置技能删除被拒绝
    if (msg.includes('内置技能')) {
      return NextResponse.json({ error: '内置技能不可删除' }, { status: 400 })
    }
    logger.error('删除技能失败', { userId: session.userId, skillId: id, error: msg })
    return NextResponse.json({ error: '删除技能失败' }, { status: 500 })
  }
}
