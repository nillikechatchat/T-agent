import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { initScheduler } from '@/lib/scheduler'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/tasks/scheduled —— 返回所有启用的定时任务列表（用于调度器管理界面）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  // 顺带确保调度器已启动
  try { initScheduler() } catch {}

  const tasks = await db.task.findMany({
    where: {
      scheduleEnabled: true,
      ...(session.role === 'admin' ? {} : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }),
    },
    orderBy: { nextRunAt: 'asc' },
    include: { agent: true },
    take: 200,
  })
  return NextResponse.json({ tasks })
}
