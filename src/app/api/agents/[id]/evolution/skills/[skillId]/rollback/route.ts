import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { getSkillById, archiveSkill } from '@/lib/harness-evolution/skill-evolution'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { skillId, reason } = body as { skillId?: string; reason?: string }
  if (!skillId) return NextResponse.json({ error: '缺少 skillId' }, { status: 400 })
  const skill = await getSkillById(id, skillId)
  if (!skill) return NextResponse.json({ error: 'Skill 不存在' }, { status: 404 })
  await archiveSkill(id, skillId, reason || 'Manual rollback')
  return NextResponse.json({ archived: true, skillId })
}
