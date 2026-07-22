import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { createEvolutionRun } from '@/lib/evolution/orchestrator'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const runs = await db.evolutionRun.findMany({ where: { agentId: id }, orderBy: { createdAt: 'desc' }, take: 50, include: { candidates: true } })
  return NextResponse.json({ runs })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const result = await createEvolutionRun(id, 'manual')
  return NextResponse.json(result, { status: result.run ? 201 : 409 })
}
