import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { rollbackEvolutionRelease } from '@/lib/evolution/release-controller'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { MAX_EVOLUTION_NOTE_LENGTH, parseEvolutionNote } from '@/lib/evolution-note-input'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') return NextResponse.json({ error: '仅管理员可回滚发布' }, { status: 403 })
  const { id } = await params
  const release = await db.evolutionRelease.findUnique({ where: { id }, select: { agentId: true, publishedVersion: true, status: true } })
  if (!release || !await requireAgentAccess(release.agentId, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  if (release.status !== 'published') return NextResponse.json({ error: '仅已发布版本可以回滚' }, { status: 409 })
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as { version?: number; note?: string }
  const requestedVersion = Number.isInteger(body.version) ? Number(body.version) : null
  if (requestedVersion !== null && (requestedVersion < 0 || requestedVersion >= release.publishedVersion)) {
    return NextResponse.json({ error: '回滚目标必须早于当前发布版本' }, { status: 400 })
  }
  let version = requestedVersion ?? -1
  if (version < 0) {
    const previous = await db.agentVersion.findFirst({
      where: { agentId: release.agentId, version: { lt: release.publishedVersion } },
      orderBy: { version: 'desc' },
      select: { version: true },
    })
    version = previous?.version ?? -1
  }
  if (!Number.isInteger(version) || version < 0) return NextResponse.json({ error: '回滚版本无效' }, { status: 400 })
  const note = parseEvolutionNote(body.note, '管理员回滚')
  if (note === null) return NextResponse.json({ error: `note 必须是字符串且不超过 ${MAX_EVOLUTION_NOTE_LENGTH} 字符` }, { status: 400 })
  const restored = await rollbackEvolutionRelease(release.agentId, version, note, session.userId)
  if (!restored) return NextResponse.json({ error: '目标版本不存在' }, { status: 404 })
  return NextResponse.json({ restored: true, version })
}
