import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { canAccessTaskLoop, enqueueTaskLoopMessage, isTaskLoopRunning } from '@/lib/task-loop'
import { db } from '@/lib/db'
import { logger } from '@/lib/logger'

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
  if (!isTaskLoopRunning(id) || loop.status !== 'running') {
    return NextResponse.json({ error: '只能纠偏正在运行的任务循环' }, { status: 409 })
  }
  const body = await req.json().catch(() => null)
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message || message.length > 20_000) {
    return NextResponse.json({ error: 'message 长度需为 1–20000 字符' }, { status: 400 })
  }
  try {
    await enqueueTaskLoopMessage(id, 'steer', message)
    return NextResponse.json({ ok: true })
  } catch (e) {
    logger.error('任务循环纠偏入队失败', { userId: session.userId, taskLoopId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '纠偏入队失败，请稍后重试' }, { status: 500 })
  }
}
