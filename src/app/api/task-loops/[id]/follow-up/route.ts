import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { canAccessTaskLoop, enqueueTaskLoopMessage, startTaskLoop } from '@/lib/task-loop'
import { db } from '@/lib/db'
import { enforceUsageQuota } from '@/lib/quota-response'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

const MAX_FOLLOW_UP_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  const loop = await db.taskLoop.findUnique({ where: { id } })
  if (!loop) return NextResponse.json({ error: '未找到该任务循环' }, { status: 404 })
  if (!await canAccessTaskLoop(loop, session)) {
    return NextResponse.json({ error: '无权操作该任务循环' }, { status: 403 })
  }
  const parsed = await readJsonBody<{ message?: unknown }>(req, MAX_FOLLOW_UP_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const message = typeof parsed.body.message === 'string' ? parsed.body.message.trim() : ''
  if (!message || message.length > 20_000) {
    return NextResponse.json({ error: 'message 长度需为 1–20000 字符' }, { status: 400 })
  }
  try {
    const wasTerminal = ['completed', 'aborted', 'failed'].includes(loop.status)
    if (wasTerminal) {
      const quotaGate = await enforceUsageQuota(session)
      if (!quotaGate.ok) return quotaGate.response
    }
    await enqueueTaskLoopMessage(id, 'follow_up', message)
    if (wasTerminal) await startTaskLoop(id, message)
    return NextResponse.json({ ok: true })
  } catch (error) {
    logger.error('任务循环追问入队失败', { userId: session.userId, taskLoopId: id, error: error instanceof Error ? error.message : String(error) })
    return NextResponse.json({ error: '追问入队失败，请稍后重试' }, { status: 409 })
  }
}
