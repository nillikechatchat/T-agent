import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { convertInboxItemToTask } from '@/lib/personal-inbox'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, itemId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const result = await convertInboxItemToTask(id, itemId)
  if (!result) return NextResponse.json({ error: '事件不存在' }, { status: 404 })
  return NextResponse.json(result, { status: result.reused ? 200 : 201 })
}
