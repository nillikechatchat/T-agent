import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { canAccessTaskLoop, isTaskLoopRunning, startTaskLoop } from '@/lib/task-loop'
import { db } from '@/lib/db'
import { enforceUsageQuota } from '@/lib/quota-response'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

const MAX_RESUME_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// POST /api/task-loops/[id]/resume — 从暂停/失败断点恢复任务循环
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params

  try {
    const loop = await db.taskLoop.findUnique({ where: { id } })
    if (!loop) return NextResponse.json({ error: '未找到该任务循环' }, { status: 404 })
    if (!await canAccessTaskLoop(loop, session)) {
      return NextResponse.json({ error: '无权恢复该任务循环' }, { status: 403 })
    }
    if (isTaskLoopRunning(id) || loop.status === 'running') {
      return NextResponse.json({ error: '任务循环正在运行' }, { status: 409 })
    }
    if (loop.status === 'completed' || loop.status === 'aborted') {
      return NextResponse.json({ error: '任务循环已结束，无法恢复' }, { status: 409 })
    }
    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response
    const parsed = await readJsonBody<{ message?: unknown }>(req, MAX_RESUME_BODY_BYTES)
    if (!parsed.ok) return parsed.response
    const input = typeof parsed.body.message === 'string' ? parsed.body.message.trim() : undefined
    if (input !== undefined && (input.length === 0 || input.length > 20_000)) {
      return NextResponse.json({ error: 'message 长度需为 1–20000 字符' }, { status: 400 })
    }
    await startTaskLoop(id, input || undefined)
    return NextResponse.json({ ok: true, id, status: 'running' })
  } catch (e) {
    logger.error('恢复任务循环失败', { userId: session.userId, taskLoopId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '恢复任务循环失败' }, { status: 500 })
  }
}
