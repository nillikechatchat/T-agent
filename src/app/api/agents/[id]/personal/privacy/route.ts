import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { listMemoryBlockRevisions } from '@/lib/memory-blocks'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const limit = Number(req.nextUrl.searchParams.get('limit') || 100)
  const revisions = await listMemoryBlockRevisions(id, Number.isFinite(limit) ? limit : 100)
  return NextResponse.json({ revisions })
}
