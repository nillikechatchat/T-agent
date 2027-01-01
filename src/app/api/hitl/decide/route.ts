import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getHITLManager } from '@/lib/hitl-manager'
import { db } from '@/lib/db'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { snapshotId, decision, modifiedArgs, allowAllForSession } = body

    if (!snapshotId || !decision) {
      return NextResponse.json(
        { error: 'snapshotId and decision are required' },
        { status: 400 }
      )
    }

    if (!['approved', 'rejected'].includes(decision)) {
      return NextResponse.json(
        { error: 'decision must be "approved" or "rejected"' },
        { status: 400 }
      )
    }

    const hitlManager = getHITLManager()
    const existing = await hitlManager.getSnapshot(snapshotId)
    if (!existing) {
      return NextResponse.json({ error: 'snapshot not found' }, { status: 404 })
    }
    const conversation = await db.conversation.findUnique({
      where: { id: existing.conversationId },
      select: { createdBy: true },
    })
    if (!conversation || (session.role !== 'admin' && conversation.createdBy !== session.userId)) {
      return NextResponse.json({ error: '无权审批该工具调用' }, { status: 403 })
    }
    const result = await hitlManager.handleDecision(
      snapshotId,
      decision,
      modifiedArgs,
      session.userId,
    )

    if (allowAllForSession && decision === 'approved') {
      hitlManager.allowAllForSession(existing.conversationId)
    }

    if (!result) {
      return NextResponse.json({ error: 'snapshot not found' }, { status: 404 })
    }

    if (result.status === 'rejected') {
      await db.streamCheckpoint.deleteMany({
        where: { agentId: existing.agentId, conversationId: existing.conversationId },
      })
    }

    return NextResponse.json({
      snapshot: {
        id: result.id,
        status: result.status,
        approvalLevel: result.approvalLevel,
        modifiedArgs: result.modifiedArgs,
        decidedAt: result.decidedAt,
      },
      resumeRequired: ['approved', 'modified'].includes(result.status),
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
