import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { getSkillById, archiveSkill } from '@/lib/harness-evolution/skill-evolution'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const body = await req.json().catch(() => ({}))
  const { skillId, reason } = body as { skillId?: string; reason?: string }
  if (!skillId) return NextResponse.json({ error: '缺少 skillId' }, { status: 400 })
  const skill = await getSkillById(id, skillId)
  if (!skill) return NextResponse.json({ error: 'Skill 不存在' }, { status: 404 })
  await archiveSkill(id, skillId, reason || 'Manual rollback')
  return NextResponse.json({ archived: true, skillId })
}
