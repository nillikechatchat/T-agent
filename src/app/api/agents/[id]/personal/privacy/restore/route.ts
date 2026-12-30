import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { restoreMemoryBlockRevision } from '@/lib/memory-blocks'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const body = await req.json().catch(() => null) as { revisionId?: unknown } | null
  const revisionId = typeof body?.revisionId === 'string' ? body.revisionId.trim() : ''
  if (!revisionId) {
    return NextResponse.json({ error: 'revisionId 必填' }, { status: 400 })
  }
  const block = await restoreMemoryBlockRevision(id, revisionId, session.userId)
  if (!block) {
    return NextResponse.json({ error: '未找到对应记忆记录或该版本已不存在' }, { status: 404 })
  }
  return NextResponse.json({ block })
}
