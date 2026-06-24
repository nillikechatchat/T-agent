import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { updateSkill, deleteSkill, rowToSkill, type SkillInput } from '@/lib/skills'

export const dynamic = 'force-dynamic'

// GET /api/skills/[id] — 返回单个技能详情（使用 rowToSkill 保证 tags/tools 格式一致）
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const skill = await db.skill.findUnique({ where: { id } })
    if (!skill) return NextResponse.json({ error: '未找到' }, { status: 404 })
    return NextResponse.json({ skill: rowToSkill(skill) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// PATCH /api/skills/[id] — 更新技能
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const body = (await req.json()) as SkillInput

    const existing = await db.skill.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })

    const skill = await updateSkill(id, body)
    return NextResponse.json({ skill })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// DELETE /api/skills/[id] — 删除技能（内置技能不允许删除）
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    await deleteSkill(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    const msg = (e as Error).message
    // 内置技能删除被拒绝
    if (msg.includes('内置技能')) {
      return NextResponse.json({ error: msg }, { status: 400 })
    }
    return NextResponse.json({ error: msg }, { status: 500 })
  }
}
