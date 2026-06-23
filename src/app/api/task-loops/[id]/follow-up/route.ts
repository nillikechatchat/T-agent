import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// POST /api/task-loops/[id]/follow-up — 向任务循环追加 follow_up 消息
// 请求体: { message: string }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params

    // 1. 查询 TaskLoop 记录
    const taskLoop = await db.taskLoop.findUnique({ where: { id } })
    if (!taskLoop) return NextResponse.json({ error: '未找到该任务循环' }, { status: 404 })

    const body = await req.json()
    const { message } = body
    if (!message || typeof message !== 'string') {
      return NextResponse.json({ error: 'message 必填且必须为字符串' }, { status: 400 })
    }

    // 2. 解析 followUpQueue JSON，push 新消息
    let queue: string[] = []
    try {
      queue = JSON.parse(taskLoop.followUpQueue || '[]')
    } catch {
      queue = []
    }
    queue.push(message)

    // 3. 写回 DB
    await db.taskLoop.update({
      where: { id },
      data: { followUpQueue: JSON.stringify(queue) },
    })

    // 4. 返回成功
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
