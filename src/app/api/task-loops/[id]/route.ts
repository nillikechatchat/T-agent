import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { updateTaskLoopStatus, canAccessTaskLoop, type TaskLoopStatus } from '@/lib/task-loop'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// GET /api/task-loops/[id] — 返回单个任务循环详情
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params

  try {
    const taskLoop = await db.taskLoop.findUnique({ where: { id } })
    if (!taskLoop) return NextResponse.json({ error: '未找到该任务循环' }, { status: 404 })
    if (!await canAccessTaskLoop(taskLoop, session)) {
      return NextResponse.json({ error: '无权查看该任务循环' }, { status: 403 })
    }
    return NextResponse.json({ taskLoop })
  } catch (e) {
    logger.error('获取任务循环详情失败', { userId: session.userId, taskLoopId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '获取任务循环详情失败' }, { status: 500 })
  }
}

// PATCH /api/task-loops/[id] — 更新任务循环状态
// 请求体: { status: TaskLoopStatus, result?: string }
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params

  try {
    const existing = await db.taskLoop.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: '未找到该任务循环' }, { status: 404 })
    if (!await canAccessTaskLoop(existing, session)) {
      return NextResponse.json({ error: '无权修改该任务循环' }, { status: 403 })
    }

    const parsed = await readJsonBody<{ status?: unknown; result?: unknown }>(req)
    if (!parsed.ok) return parsed.response
    const { status, result } = parsed.body

    if (typeof status !== 'string' || !['idle', 'running', 'paused', 'aborted', 'completed', 'failed'].includes(status)) {
      return NextResponse.json({ error: 'status 必填' }, { status: 400 })
    }
    if (result !== undefined && (typeof result !== 'string' || result.length > 20_000)) {
      return NextResponse.json({ error: 'result 必须是字符串' }, { status: 400 })
    }
    // 终态不允许被手动改回运行态，避免绕过中止/完成语义重复执行任务
    if (['aborted', 'completed'].includes(existing.status) && ['idle', 'running', 'paused'].includes(status)) {
      return NextResponse.json({ error: '已结束的任务循环不能重新激活，请使用后续追问' }, { status: 409 })
    }

    await updateTaskLoopStatus(id, status as TaskLoopStatus, result ? String(result) : undefined)
    const taskLoop = await db.taskLoop.findUnique({ where: { id } })
    return NextResponse.json({ taskLoop })
  } catch (e) {
    logger.error('更新任务循环状态失败', { userId: session.userId, taskLoopId: id, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '更新任务循环状态失败' }, { status: 500 })
  }
}
