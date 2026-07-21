import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'

export const dynamic = 'force-dynamic'

// GET /api/agents/[id]/stats — 智能体详细运行统计
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  const agent = await requireAgentAccess(id, session)
  if (!agent) return NextResponse.json({ error: '未找到' }, { status: 404 })

  const runs = await db.agentRun.findMany({
    where: { agentId: id },
    orderBy: { createdAt: 'desc' },
    take: 500,
  })

  const totalRuns = runs.length
  const successRuns = runs.filter((r) => r.status === 'success').length
  const failedRuns = runs.filter((r) => r.status === 'failed').length
  const successRate = totalRuns ? Math.round((successRuns / totalRuns) * 1000) / 10 : 100
  const totalTokens = runs.reduce((s, r) => s + r.tokensUsed, 0)
  const avgDuration = totalRuns ? Math.round(runs.reduce((s, r) => s + r.duration, 0) / totalRuns) : 0
  const avgTokens = totalRuns ? Math.round(totalTokens / totalRuns) : 0

  // 近 14 天每日统计
  const now = Date.now()
  const daily: Array<{ date: string; runs: number; success: number; failed: number; tokens: number; avgDuration: number }> = []
  for (let d = 13; d >= 0; d--) {
    const day = new Date(now - d * 86400000)
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
    const dayEnd = dayStart + 86400000
    const dayRuns = runs.filter((r) => {
      const t = r.createdAt.getTime()
      return t >= dayStart && t < dayEnd
    })
    daily.push({
      date: `${day.getMonth() + 1}/${day.getDate()}`,
      runs: dayRuns.length,
      success: dayRuns.filter((r) => r.status === 'success').length,
      failed: dayRuns.filter((r) => r.status === 'failed').length,
      tokens: dayRuns.reduce((s, r) => s + r.tokensUsed, 0),
      avgDuration: dayRuns.length
        ? Math.round(dayRuns.reduce((s, r) => s + r.duration, 0) / dayRuns.length)
        : 0,
    })
  }

  // 近期会话与任务
  const conversations = await db.conversation.findMany({
    where: { agentId: id },
    orderBy: { updatedAt: 'desc' },
    take: 5,
    include: { _count: { select: { messages: true } } },
  })
  const tasks = await db.task.findMany({
    where: { agentId: id },
    orderBy: { createdAt: 'desc' },
    take: 5,
  })

  return NextResponse.json({
    stats: {
      totalRuns,
      successRuns,
      failedRuns,
      successRate,
      totalTokens,
      avgDuration,
      avgTokens,
      daily,
      conversations,
      tasks,
    },
  })
}
