import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { rollbackEvolutionRelease } from '@/lib/evolution/release-controller'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  const parsed = await readJsonBody<{ version?: unknown; note?: unknown }>(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  if (typeof body.version !== 'number' || !Number.isInteger(body.version) || typeof body.note !== 'string') {
    return NextResponse.json({ error: '请求参数无效' }, { status: 400 })
  }
  const restored = await rollbackEvolutionRelease(id, body.version, body.note, session.userId)
  return restored ? NextResponse.json({ restored: true }) : NextResponse.json({ error: '版本不存在' }, { status: 404 })
}
