import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { getSubagentTask, executeSubagentTask, cancelSubagentTask, canAccessSubagentTask } from '@/lib/subagent'

export const dynamic = 'force-dynamic'

// 获取子智能体任务详情
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const task = await getSubagentTask(id)
    if (!task) {
      return NextResponse.json({ error: '子智能体任务不存在' }, { status: 404 })
    }
    if (!await canAccessSubagentTask(task, session)) {
      return NextResponse.json({ error: '无权查看该子任务' }, { status: 403 })
    }
    return NextResponse.json({ task })
  } catch (e) {
    logger.error('子智能体操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '子智能体操作失败' }, { status: 500 })
  }
}

// 执行 / 重新执行子智能体任务
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params

    // 校验任务是否存在
    const task = await getSubagentTask(id)
    if (!task) {
      return NextResponse.json({ error: '子智能体任务不存在' }, { status: 404 })
    }
    if (!await canAccessSubagentTask(task, session)) {
      return NextResponse.json({ error: '无权执行该子任务' }, { status: 403 })
    }

    // 执行（或重新执行）子智能体任务
    const result = await executeSubagentTask(id)
    return NextResponse.json({ taskId: id, result })
  } catch (e) {
    logger.error('子智能体操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '子智能体操作失败' }, { status: 500 })
  }
}

// 取消子智能体任务
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const task = await getSubagentTask(id)
    if (!task) return NextResponse.json({ error: '子智能体任务不存在' }, { status: 404 })
    if (!await canAccessSubagentTask(task, session)) {
      return NextResponse.json({ error: '无权取消该子任务' }, { status: 403 })
    }
    await cancelSubagentTask(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    logger.error('子智能体操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '子智能体操作失败' }, { status: 500 })
  }
}
