import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// 批量操作智能体
// body: { ids: string[], action: 'activate' | 'pause' | 'delete' }
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { ids, action } = body as { ids: string[]; action: string }

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: 'ids 不能为空' }, { status: 400 })
    }
    if (!['activate', 'pause', 'delete'].includes(action)) {
      return NextResponse.json({ error: '无效的 action，支持 activate / pause / delete' }, { status: 400 })
    }

    if (action === 'delete') {
      // 级联删除会自动处理关联的 conversations/tasks/runs
      const result = await db.agent.deleteMany({ where: { id: { in: ids } } })
      return NextResponse.json({ action, affected: result.count })
    }

    const newStatus = action === 'activate' ? 'active' : 'paused'
    const result = await db.agent.updateMany({
      where: { id: { in: ids } },
      data: { status: newStatus },
    })
    return NextResponse.json({ action, affected: result.count, status: newStatus })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
