import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { abortTaskLoop, canAccessTaskLoop } from '@/lib/task-loop'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// POST /api/task-loops/[id]/abort — 中止任务循环
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const loop = await db.taskLoop.findUnique({ where: { id } })
    if (!loop) return NextResponse.json({ error: '未找到该任务循环' }, { status: 404 })
    if (!await canAccessTaskLoop(loop, session)) {
      return NextResponse.json({ error: '无权终止该任务循环' }, { status: 403 })
    }
    await abortTaskLoop(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
