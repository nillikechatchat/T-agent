import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { executePersonalAction } from '@/lib/personal-actions'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'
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
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const actionId = typeof body.actionId === 'string' ? body.actionId.trim() : ''
  if (!actionId) {
    return NextResponse.json({ error: 'actionId 必填' }, { status: 400 })
  }
  const outcome = await executePersonalAction(id, actionId)
  if (!outcome.ok) {
    return NextResponse.json(
      { error: outcome.message, reason: outcome.reason },
      { status: outcome.reason === 'not_available' ? 409 : 422 }
    )
  }
  await db.auditLog.create({
    data: {
      agentId: id,
      userId: session.userId,
      action: 'personal.action.execute',
      resource: `${outcome.kind}:${actionId}`.slice(0, 200),
      details: JSON.stringify({ actionId, kind: outcome.kind }),
    },
  }).catch(() => {})
  return NextResponse.json(outcome)
}
