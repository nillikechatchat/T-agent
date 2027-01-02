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

const MAX_BATCH_ITEM_IDS = 30
const MAX_ITEM_ID_LENGTH = 128

function parseBatchItemIds(raw: unknown): string[] | null {
  if (raw === undefined || raw === null) return []
  if (!Array.isArray(raw)) return null
  if (raw.length > MAX_BATCH_ITEM_IDS) return null
  const ids: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string') continue
    const id = value.trim()
    if (!id) continue
    if (id.length > MAX_ITEM_ID_LENGTH) return null
    if (!ids.includes(id)) ids.push(id)
  }
  return ids
}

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
  const itemIds = parseBatchItemIds(body.itemIds)
  if (itemIds === null) {
    return NextResponse.json(
      { error: `itemIds 必须是不超过 ${MAX_BATCH_ITEM_IDS} 项的字符串数组` },
      { status: 400 }
    )
  }
  const snoozeHours = body.snoozeHours === undefined ? undefined : Number(body.snoozeHours)
  if (snoozeHours !== undefined && (!Number.isFinite(snoozeHours) || snoozeHours < 1 || snoozeHours > 720)) {
    return NextResponse.json({ error: 'snoozeHours 必须在 1-720 之间' }, { status: 400 })
  }
  if (body.mode === 'apply') {
    const result = await applyInboxTriageBatch(id, {
      itemIds,
      applyArchive: body.applyArchive === true,
      applySnooze: body.applySnooze === true,
      applyTask: body.applyTask === true,
      snoozeHours,
    })
    return NextResponse.json(result)
  }
  const rawLimit = body.limit === undefined ? 20 : Number(body.limit)
  const limit = Number.isFinite(rawLimit) ? Math.min(30, Math.max(1, Math.trunc(rawLimit))) : 20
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
