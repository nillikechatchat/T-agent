import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { listMemoryBlockRevisions } from '@/lib/memory-blocks'
import { requireSession } from '@/lib/session-guard'
import { parseBoundedInt } from '@/lib/query-filter-input'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const limit = parseBoundedInt(req.nextUrl.searchParams.get('limit'), 100, 1, 200)
  const revisions = await listMemoryBlockRevisions(id, limit)
  return NextResponse.json({ revisions })
}
