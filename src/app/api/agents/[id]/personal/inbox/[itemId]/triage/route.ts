import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { triageInboxItem } from '@/lib/personal-inbox'
import { notifyTriageResultsForAgent } from '@/lib/personal-inbox-push'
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
  const result = await triageInboxItem(id, itemId)
  if (!result) return NextResponse.json({ error: '事件不存在' }, { status: 404 })
  void notifyTriageResultsForAgent(id, [{
    itemId: result.item.id,
    title: typeof result.item.title === 'string' ? result.item.title : '',
    priority: typeof result.triage?.priority === 'string' ? result.triage.priority : 'medium',
    actionType: typeof result.triage?.actionType === 'string' ? result.triage.actionType : '',
    duplicateOf: typeof result.triage?.duplicateOf === 'string' ? result.triage.duplicateOf : '',
  }], new Date()).catch(() => {})
  return NextResponse.json(result)
}
