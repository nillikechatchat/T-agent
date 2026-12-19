import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { approveEvolutionRelease } from '@/lib/evolution/release-controller'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '仅管理员可审批发布' }, { status: 403 })
  const { id } = await params
  const release = await db.evolutionRelease.findUnique({ where: { id }, select: { agentId: true } })
  if (!release || !await requireAgentAccess(release.agentId, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const body = await req.json().catch(() => ({})) as { note?: string }
  const published = await approveEvolutionRelease(release.agentId, id, session.userId, typeof body.note === 'string' ? body.note : '')
  if (!published) return NextResponse.json({ error: '发布项不可审批、已过期或基线已变化' }, { status: 409 })
  return NextResponse.json({ release: published })
}
