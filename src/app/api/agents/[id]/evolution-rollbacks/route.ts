import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { rollbackEvolutionRelease } from '@/lib/evolution/release-controller'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const body = await req.json().catch(() => ({}))
  if (!Number.isInteger(body.version) || typeof body.note !== 'string') return NextResponse.json({ error: '请求参数无效' }, { status: 400 })
  const restored = await rollbackEvolutionRelease(id, body.version, body.note)
  return restored ? NextResponse.json({ restored: true }) : NextResponse.json({ error: '版本不存在' }, { status: 404 })
}
