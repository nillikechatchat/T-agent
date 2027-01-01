import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { executeScheduledTask } from '@/lib/scheduler'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import { rateLimit } from '@/lib/rate-limit'
import { enforceUsageQuota } from '@/lib/quota-response'

export const dynamic = 'force-dynamic'
// 手动触发可能耗时较长（LLM 调用），放宽超时
export const maxDuration = 300

// POST /api/tasks/[id]/run —— 手动触发任务执行
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 限流：手动触发会真实调用 LLM，按用户限制频率避免刷爆模型账单
  const limited = await rateLimit(`task-run:${session.userId}`, { max: 10, windowMs: 60_000 })
  if (limited) return limited

  const { id } = await params
  const task = await db.task.findUnique({ where: { id } })
  if (!task) return NextResponse.json({ error: '任务不存在' }, { status: 404 })
  if (session.role === 'viewer') {
    return NextResponse.json({ error: '只读账号无法执行任务' }, { status: 403 })
  }
  if (session.role !== 'admin' && task.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权执行该任务' }, { status: 403 })
  }
  if (!await requireAgentAccess(task.agentId, session)) {
    return NextResponse.json({ error: '无权使用该任务关联的智能体' }, { status: 403 })
  }

  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response

  const result = await executeScheduledTask(id)
  if (!result.success) {
    const status = result.error?.includes('正在执行') ? 409 : 500
    return NextResponse.json({ error: result.error || '执行失败', reply: result.reply }, { status })
  }
  return NextResponse.json({ ok: true, reply: result.reply })
}
