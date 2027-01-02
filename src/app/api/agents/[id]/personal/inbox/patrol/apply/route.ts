import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { applyInboxPatrolDigest } from '@/lib/personal-inbox-patrol'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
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
        .slice(0, 30)
    : undefined
  const { applied, digest } = await applyInboxPatrolDigest(id, {
    applyArchive: body.applyArchive !== false,
    applyTask: body.applyTask !== false,
    applySnooze: body.applySnooze === true,
    snoozeHours: typeof body.snoozeHours === 'number' && Number.isFinite(body.snoozeHours)
      ? body.snoozeHours
      : undefined,
    itemIds,
  })
  if (!applied) {
    return NextResponse.json({ error: '没有可应用的巡检建议', digest }, { status: 409 })
  }
  return NextResponse.json({ result: applied, digest })
}
