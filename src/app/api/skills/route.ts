import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { createSkill, rowToSkill, type SkillInput } from '@/lib/skills'
import { validateSkillInput } from '@/lib/skill-input'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// GET /api/skills — 返回所有技能，支持 ?enabled=true 过滤
// 注意：DB 中 tags/tools 是字符串（逗号分隔/JSON），需通过 rowToSkill 转换为数组
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { searchParams } = new URL(req.url)
    const enabledParam = searchParams.get('enabled')

    const where: { enabled?: boolean } = {}
    if (enabledParam === 'true') where.enabled = true
    else if (enabledParam === 'false') where.enabled = false

    const rows = await db.skill.findMany({
      where,
      orderBy: [{ isBuiltin: 'desc' }, { name: 'asc' }],
    })
    // 转换为前端期望的格式（tags/tools 为数组）
    const skills = rows.map(rowToSkill)
    return NextResponse.json({ skills })
  } catch (e) {
    logger.error('获取技能列表失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取技能列表失败' }, { status: 500 })
  }
}

// POST /api/skills — 创建新技能
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可创建全局技能' }, { status: 403 })
  }

  try {
    const parsed = await readJsonBody<unknown>(req)
    if (!parsed.ok) return parsed.response
    const validated = validateSkillInput(parsed.body)
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
    if (!validated.value.name) {
      return NextResponse.json({ error: 'name 必填' }, { status: 400 })
    }

    const skill = await createSkill(validated.value as SkillInput)
    return NextResponse.json({ skill }, { status: 201 })
  } catch (e) {
    // 唯一约束冲突（name 重复）
    if ((e as Error).message?.includes('Unique constraint')) {
      return NextResponse.json({ error: '技能名已存在' }, { status: 409 })
    }
    logger.error('创建技能失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '创建技能失败' }, { status: 500 })
  }
}
