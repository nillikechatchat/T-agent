import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import {
  INBOX_PRIORITIES,
  INBOX_STATUSES,
  updateInboxItem,
  type InboxPriority,
  type InboxStatus,
} from '@/lib/personal-inbox'
import { recordDailyPlanFeedbackFromStatus } from '@/lib/personal-daily-plan-feedback'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, itemId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const status = typeof body.status === 'string' && (INBOX_STATUSES as readonly string[]).includes(body.status)
    ? body.status as InboxStatus
    : undefined
  const priority = typeof body.priority === 'string' && (INBOX_PRIORITIES as readonly string[]).includes(body.priority)
    ? body.priority as InboxPriority
    : undefined
  if (!status && !priority && body.snoozeHours === undefined) {
    return NextResponse.json({ error: '没有可更新的字段' }, { status: 400 })
  }
  const item = await updateInboxItem(id, itemId, {
    status,
    priority,
    snoozeHours: typeof body.snoozeHours === 'number' ? body.snoozeHours : undefined,
  })
  if (!item) return NextResponse.json({ error: '事件不存在' }, { status: 404 })
  if (status) {
    await recordDailyPlanFeedbackFromStatus(
      id,
      { id: item.id, metadata: item.metadata, priority: item.priority },
      status
    ).catch(() => {})
  }
  return NextResponse.json({ item })
}
