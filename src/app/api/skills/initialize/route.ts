import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { initBuiltinSkills } from '@/lib/skills'

export const dynamic = 'force-dynamic'

// POST /api/skills/initialize — 初始化内置技能
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    await initBuiltinSkills()
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
