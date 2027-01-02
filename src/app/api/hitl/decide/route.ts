import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { getHITLManager } from '@/lib/hitl-manager'
import { db } from '@/lib/db'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

const MAX_MODIFIED_ARGS_BYTES = 32 * 1024

export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { snapshotId, decision, modifiedArgs, allowAllForSession } = body

    if (typeof snapshotId !== 'string' || !snapshotId.trim() || typeof decision !== 'string') {
      return NextResponse.json(
        { error: 'snapshotId and decision are required' },
        { status: 400 }
      )
    }

    if (decision !== 'approved' && decision !== 'rejected') {
      return NextResponse.json(
        { error: 'decision must be "approved" or "rejected"' },
        { status: 400 }
      )
    }
    if (modifiedArgs !== undefined && (typeof modifiedArgs !== 'object' || modifiedArgs === null || Array.isArray(modifiedArgs))) {
      return NextResponse.json({ error: 'modifiedArgs must be an object' }, { status: 400 })
    }
    if (modifiedArgs !== undefined) {
      let serialized: string
      try {
        serialized = JSON.stringify(modifiedArgs)
      } catch {
        return NextResponse.json({ error: 'modifiedArgs 无法序列化' }, { status: 400 })
      }
      if (serialized.length > MAX_MODIFIED_ARGS_BYTES) {
        return NextResponse.json(
          { error: `modifiedArgs 过大（上限 ${MAX_MODIFIED_ARGS_BYTES / 1024}KB）` },
          { status: 400 }
        )
      }
    }
    if (allowAllForSession !== undefined && typeof allowAllForSession !== 'boolean') {
      return NextResponse.json({ error: 'allowAllForSession must be a boolean' }, { status: 400 })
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
    logger.error('审批操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '审批操作失败' }, { status: 500 })
  }
}
