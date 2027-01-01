import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { canAccessTaskLoop, isTaskLoopRunning, startTaskLoop } from '@/lib/task-loop'
import { db } from '@/lib/db'
import { enforceUsageQuota } from '@/lib/quota-response'

export const dynamic = 'force-dynamic'

// POST /api/task-loops/[id]/resume — 从暂停/失败断点恢复任务循环
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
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
    const body = await req.json().catch(() => null)
    const input = typeof body?.message === 'string' ? body.message.trim() : undefined
    await startTaskLoop(id, input || undefined)
    return NextResponse.json({ ok: true, id, status: 'running' })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
