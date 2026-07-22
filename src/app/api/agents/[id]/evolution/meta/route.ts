import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { getMetaSkillConfig, updateMetaSkillConfig } from '@/lib/harness-evolution/meta-skill'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const config = await getMetaSkillConfig(id)
  return NextResponse.json({ config })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const body = await req.json().catch(() => ({}))
  const updated = await updateMetaSkillConfig(id, body)
  if (!updated) return NextResponse.json({ error: '参数非法' }, { status: 400 })
  return NextResponse.json({ config: updated })
}
