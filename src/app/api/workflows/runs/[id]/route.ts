import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// 获取单次执行详情（含步骤 JSON）
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const run = await db.workflowRun.findUnique({
    where: { id },
    select: {
      id: true,
      createdBy: true,
      workflowId: true,
      workflowName: true,
      input: true,
      finalOutput: true,
      steps: true,
      success: true,
      status: true,
      resumable: true,
      totalSteps: true,
      successSteps: true,
      failedSteps: true,
      totalTokens: true,
      totalDuration: true,
      nodeCount: true,
      edgeCount: true,
      createdAt: true,
    },
  })
  if (!run) return NextResponse.json({ error: '执行记录不存在' }, { status: 404 })
  if (session.role !== 'admin' && run.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权查看该执行记录' }, { status: 403 })
  }
  return NextResponse.json({ run: { ...run, steps: JSON.parse(run.steps) } })
}

// 删除执行记录
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '只有管理员可以删除工作流执行记录' }, { status: 403 })
  }

  const { id } = await params
  await db.workflowRun.delete({ where: { id } })
  return NextResponse.json({ ok: true })
}
