import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { updateTaskLoopStatus } from '@/lib/task-loop'

export const dynamic = 'force-dynamic'

// POST /api/task-loops/[id]/abort — 中止任务循环
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    await updateTaskLoopStatus(id, 'aborted')
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
