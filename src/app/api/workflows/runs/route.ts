import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// 列出工作流执行历史（可选按 workflowId / success / 搜索词 / 时间范围筛选）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const url = new URL(req.url)
  const workflowId = url.searchParams.get('workflowId')
  const success = url.searchParams.get('success')
  const q = url.searchParams.get('q')?.trim()
  const range = url.searchParams.get('range') // today / 7d / 30d / all
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '20'), 50)

  const where: Record<string, unknown> = session.role === 'admin' ? {} : { createdBy: session.userId }
  if (workflowId) where.workflowId = workflowId
  if (success === 'true') where.success = true
  if (success === 'false') where.success = false
  if (q) {
    where.OR = [
      { workflowName: { contains: q } },
      { input: { contains: q } },
      { finalOutput: { contains: q } },
    ]
  }
  if (range && range !== 'all') {
    const now = Date.now()
    let since: number
    if (range === 'today') {
      const d = new Date()
      since = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()
    } else if (range === '7d') {
      since = now - 7 * 24 * 60 * 60 * 1000
    } else if (range === '30d') {
      since = now - 30 * 24 * 60 * 60 * 1000
    } else {
      since = 0
    }
    if (since > 0) {
      where.createdAt = { gte: new Date(since) }
    }
  }

  const runs = await db.workflowRun.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit,
    select: {
      id: true,
      workflowId: true,
      workflowName: true,
      input: true,
      finalOutput: true,
      success: true,
      totalSteps: true,
      successSteps: true,
      failedSteps: true,
      totalTokens: true,
      totalDuration: true,
      nodeCount: true,
      edgeCount: true,
      createdAt: true,
      status: true,
      resumable: true,
    },
  })

  return NextResponse.json({ runs })
}

// 批量删除执行历史
export async function DELETE(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response
    if (session.role !== 'admin') {
      return NextResponse.json({ error: '只有管理员可以删除工作流执行记录' }, { status: 403 })
    }

    const body = await req.json()
    const { ids } = body as { ids?: string[]; all?: boolean }
    if (Array.isArray(ids) && ids.length > 0) {
      const result = await db.workflowRun.deleteMany({ where: { id: { in: ids } } })
      return NextResponse.json({ deleted: result.count })
    }
    return NextResponse.json({ error: 'ids 不能为空' }, { status: 400 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
