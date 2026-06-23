import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { createTaskLoop } from '@/lib/task-loop'

export const dynamic = 'force-dynamic'

// GET /api/task-loops — 返回任务循环列表，支持 ?status=running 过滤
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { searchParams } = new URL(req.url)
    const status = searchParams.get('status')

    const where = status ? { status } : {}
    const taskLoops = await db.taskLoop.findMany({
      where,
      orderBy: { createdAt: 'desc' },
    })
    return NextResponse.json({ taskLoops })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// POST /api/task-loops — 创建新任务循环
// 请求体: { agentId: string, conversationId: string, maxTurns?: number }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const body = await req.json()
    const { agentId, conversationId, maxTurns } = body

    if (!agentId || !conversationId) {
      return NextResponse.json(
        { error: 'agentId 和 conversationId 必填' },
        { status: 400 }
      )
    }

    const id = await createTaskLoop(
      String(agentId),
      String(conversationId),
      typeof maxTurns === 'number' ? maxTurns : 20
    )
    return NextResponse.json({ id }, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
