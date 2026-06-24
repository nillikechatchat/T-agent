import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getAllSkills, getSkillsByCategory, SKILL_STATS } from '@/lib/skills-catalog'

export const dynamic = 'force-dynamic'

// GET /api/skills/catalog — 返回技能目录
// 支持 ?category=xxx 按分类过滤
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { searchParams } = new URL(req.url)
  const category = searchParams.get('category')

  const skills = category
    ? getSkillsByCategory(category as never)
    : getAllSkills()

  return NextResponse.json({ skills, stats: SKILL_STATS })
}
