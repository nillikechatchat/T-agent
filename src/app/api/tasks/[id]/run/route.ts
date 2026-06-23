import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { executeScheduledTask } from '@/lib/scheduler'

export const dynamic = 'force-dynamic'
// 手动触发可能耗时较长（LLM 调用），放宽超时
export const maxDuration = 300

// POST /api/tasks/[id]/run —— 手动触发任务执行
export async function POST(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const task = await db.task.findUnique({ where: { id } })
  if (!task) return NextResponse.json({ error: '任务不存在' }, { status: 404 })

  const result = await executeScheduledTask(id)
  if (!result.success) {
    return NextResponse.json({ error: result.error || '执行失败', reply: result.reply }, { status: 500 })
  }
  return NextResponse.json({ ok: true, reply: result.reply })
}
