import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// 列出工作流执行历史（可选按 workflowId 筛选）
export async function GET(req: Request) {
  const url = new URL(req.url)
  const workflowId = url.searchParams.get('workflowId')
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '20'), 50)

  const runs = await db.workflowRun.findMany({
    where: workflowId ? { workflowId } : undefined,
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
    },
  })

  return NextResponse.json({ runs })
}
