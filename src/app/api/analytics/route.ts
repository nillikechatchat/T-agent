import { NextResponse } from 'next/server'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET() {
  const [agents, tasks, runs, conversations] = await Promise.all([
    db.agent.findMany(),
    db.task.findMany(),
    db.agentRun.findMany({ orderBy: { createdAt: 'desc' }, take: 500 }),
    db.conversation.findMany(),
  ])

  const totalAgents = agents.length
  const activeAgents = agents.filter((a) => a.status === 'active').length
  const totalRuns = agents.reduce((s, a) => s + a.totalRuns, 0) + runs.length
  const totalTokens = runs.reduce((s, r) => s + r.tokensUsed, 0)
  const successRuns = runs.filter((r) => r.status === 'success').length
  const successRate = runs.length ? Math.round((successRuns / runs.length) * 1000) / 10 : 100
  const avgDuration = runs.length
    ? Math.round(runs.reduce((s, r) => s + r.duration, 0) / runs.length)
    : 0

  const pendingTasks = tasks.filter((t) => t.status === 'pending').length
  const inProgressTasks = tasks.filter((t) => t.status === 'in_progress').length
  const completedTasks = tasks.filter((t) => t.status === 'completed').length

  // Runs per day (last 14 days)
  const now = Date.now()
  const days: Array<{ date: string; runs: number; success: number; failed: number; tokens: number }> = []
  for (let d = 13; d >= 0; d--) {
    const day = new Date(now - d * 86400000)
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
    const dayEnd = dayStart + 86400000
    const dayRuns = runs.filter((r) => {
      const t = r.createdAt.getTime()
      return t >= dayStart && t < dayEnd
    })
    days.push({
      date: `${day.getMonth() + 1}/${day.getDate()}`,
      runs: dayRuns.length,
      success: dayRuns.filter((r) => r.status === 'success').length,
      failed: dayRuns.filter((r) => r.status === 'failed').length,
      tokens: dayRuns.reduce((s, r) => s + r.tokensUsed, 0),
    })
  }

  // Runs per agent
  const runsPerAgent = agents.map((a) => ({
    name: a.name,
    type: a.type,
    runs: runs.filter((r) => r.agentId === a.id).length + a.totalRuns,
    tokens: runs.filter((r) => r.agentId === a.id).reduce((s, r) => s + r.tokensUsed, 0),
    successRate: a.successRate,
  }))

  return NextResponse.json({
    overview: {
      totalAgents,
      activeAgents,
      totalRuns,
      totalTokens,
      successRate,
      avgDuration,
      totalConversations: conversations.length,
      pendingTasks,
      inProgressTasks,
      completedTasks,
    },
    runsPerDay: days,
    runsPerAgent,
  })
}
