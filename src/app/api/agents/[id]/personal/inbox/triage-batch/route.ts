import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import {
  applyInboxTriageBatch,
  triageInboxBatch,
} from '@/lib/personal-inbox'
import { notifyTriageResultsForAgent } from '@/lib/personal-inbox-push'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const itemIds = Array.isArray(body.itemIds)
    ? body.itemIds
        .map((value) => typeof value === 'string' ? value.trim() : '')
        .filter(Boolean)
    : []
  if (body.mode === 'apply') {
    const result = await applyInboxTriageBatch(id, {
      itemIds,
      applyArchive: body.applyArchive === true,
      applySnooze: body.applySnooze === true,
      applyTask: body.applyTask === true,
      snoozeHours: typeof body.snoozeHours === 'number' ? body.snoozeHours : undefined,
    })
    return NextResponse.json(result)
  }
  const limit = typeof body.limit === 'number' ? body.limit : 20
  const suggestions = await triageInboxBatch(id, { limit })
  if (suggestions.length > 0) {
    void notifyTriageResultsForAgent(id, suggestions.map((suggestion) => ({
      itemId: suggestion.itemId,
      title: suggestion.title,
      priority: suggestion.priority,
      actionType: suggestion.actionType,
      duplicateOf: suggestion.duplicateOf,
    })), new Date()).catch(() => {})
  }
  return NextResponse.json({ suggestions })
}
