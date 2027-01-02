import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { approveEvolutionRelease } from '@/lib/evolution/release-controller'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { MAX_EVOLUTION_NOTE_LENGTH, parseEvolutionNote } from '@/lib/evolution-note-input'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '仅管理员可审批发布' }, { status: 403 })
  const { id } = await params
  const release = await db.evolutionRelease.findUnique({ where: { id }, select: { agentId: true } })
  if (!release || !await requireAgentAccess(release.agentId, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as { note?: string }
  const note = parseEvolutionNote(body.note)
  if (note === null) return NextResponse.json({ error: `note 必须是字符串且不超过 ${MAX_EVOLUTION_NOTE_LENGTH} 字符` }, { status: 400 })
  const published = await approveEvolutionRelease(release.agentId, id, session.userId, note)
  if (!published) return NextResponse.json({ error: '发布项不可审批、已过期或基线已变化' }, { status: 409 })
  return NextResponse.json({ release: published })
}
