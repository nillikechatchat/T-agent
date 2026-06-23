import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { createSkill, type SkillInput } from '@/lib/skills'

export const dynamic = 'force-dynamic'

// GET /api/skills — 返回所有技能，支持 ?enabled=true 过滤
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { searchParams } = new URL(req.url)
    const enabledParam = searchParams.get('enabled')

    const where: { enabled?: boolean } = {}
    if (enabledParam === 'true') where.enabled = true
    else if (enabledParam === 'false') where.enabled = false

    const skills = await db.skill.findMany({
      where,
      orderBy: [{ isBuiltin: 'desc' }, { name: 'asc' }],
    })
    return NextResponse.json({ skills })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// POST /api/skills — 创建新技能
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const body = (await req.json()) as SkillInput
    if (!body.name || typeof body.name !== 'string') {
      return NextResponse.json({ error: 'name 必填' }, { status: 400 })
    }

    const skill = await createSkill(body)
    return NextResponse.json({ skill }, { status: 201 })
  } catch (e) {
    // 唯一约束冲突（name 重复）
    if ((e as Error).message?.includes('Unique constraint')) {
      return NextResponse.json({ error: '技能名已存在' }, { status: 409 })
    }
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
