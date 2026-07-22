import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { approveEvolutionRelease } from '@/lib/evolution/release-controller'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  const release = await db.evolutionRelease.findUnique({ where: { id }, select: { agentId: true } })
  if (!release || !await requireAgentAccess(release.agentId, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const published = await approveEvolutionRelease(release.agentId, id, session.userId)
  if (!published) return NextResponse.json({ error: '发布项不可审批' }, { status: 409 })
  return NextResponse.json({ release: published })
}
