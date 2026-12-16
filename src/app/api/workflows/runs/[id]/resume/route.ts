import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { resumeWorkflowRun } from '@/lib/workflow-engine'

export const dynamic = 'force-dynamic'

// 恢复被中断的工作流运行（从最近一次层级检查点续跑）
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const run = await db.workflowRun.findUnique({
    where: { id },
    select: { id: true, createdBy: true, status: true, resumable: true },
  })
  if (!run) {
    return NextResponse.json({ error: '执行记录不存在' }, { status: 404 })
  }
  if (session.role !== 'admin' && run.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权恢复该工作流' }, { status: 403 })
  }
  if (!run.resumable || run.status === 'completed') {
    return NextResponse.json({ error: '该运行已完成或不可恢复' }, { status: 400 })
  }

  const result = await resumeWorkflowRun(id)
  return NextResponse.json({
    runId: result.runId,
    success: result.success,
    status: result.status,
    finalOutput: result.finalOutput,
    steps: result.steps,
    totalTokens: result.totalTokens,
    totalDuration: result.totalDuration,
  })
}
