import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// 批量操作智能体
// body: { ids: string[], action: 'activate' | 'pause' | 'delete' }
export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response

    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { ids, action } = body as { ids: string[]; action: string }

    if (!Array.isArray(ids) || ids.length === 0) {
      return NextResponse.json({ error: 'ids 不能为空' }, { status: 400 })
    }
    if (!['activate', 'pause', 'delete'].includes(action)) {
      return NextResponse.json({ error: '无效的 action，支持 activate / pause / delete' }, { status: 400 })
    }

    // 非 admin 只能操作自己创建的智能体
    let where: { id: { in: string[] }; createdBy?: string } = { id: { in: ids } }
    if (session.role !== 'admin') {
      where = { ...where, createdBy: session.userId }
    }

    if (action === 'delete') {
      // 级联删除会自动处理关联的 conversations/tasks/runs
      const result = await db.agent.deleteMany({ where })
      return NextResponse.json({ action, affected: result.count })
    }

    const newStatus = action === 'activate' ? 'active' : 'paused'
    const result = await db.agent.updateMany({
      where,
      data: { status: newStatus },
    })
    return NextResponse.json({ action, affected: result.count, status: newStatus })
  } catch (e) {
    logger.error('批量操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '批量操作失败' }, { status: 500 })
  }
}
