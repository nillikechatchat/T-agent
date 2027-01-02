import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { initBuiltinSkills } from '@/lib/skills'

export const dynamic = 'force-dynamic'

// POST /api/skills/initialize — 初始化内置技能
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可初始化内置技能' }, { status: 403 })
  }

  try {
    await initBuiltinSkills()
    return NextResponse.json({ ok: true })
  } catch (e) {
    logger.error('初始化技能失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '初始化技能失败' }, { status: 500 })
  }
}
