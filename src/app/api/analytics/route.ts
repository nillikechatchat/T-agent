import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { FALLBACK_MODEL } from '@/lib/constants'
import { requireSession } from '@/lib/session-guard'
import { withApiMetrics } from '@/lib/api-response-metrics'
import { getRoutingLoadAnalytics } from '@/lib/protocol-stack/route-engine'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  const visibleScope = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }
  const ownedAgentIds = session.role === 'admin'
    ? null
    : (await db.agent.findMany({ where: visibleScope, select: { id: true } })).map((agent) => agent.id)
  const [agents, tasks, runs, conversations, routingLoad] = await Promise.all([
    db.agent.findMany({ where: visibleScope }),
    db.task.findMany({ where: visibleScope }),
    db.agentRun.findMany({ where: ownedAgentIds ? { agentId: { in: ownedAgentIds } } : {}, orderBy: { createdAt: 'desc' }, take: 500 }),
    db.conversation.findMany({ where: visibleScope }),
    session.role === 'admin' ? getRoutingLoadAnalytics(14).catch(() => null) : Promise.resolve(null),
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

  // Token usage by model
  const modelMap = new Map<string, { model: string; runs: number; tokens: number; success: number; failed: number; duration: number }>()
  for (const r of runs) {
    const key = r.model || FALLBACK_MODEL
    if (!modelMap.has(key)) {
      modelMap.set(key, { model: key, runs: 0, tokens: 0, success: 0, failed: 0, duration: 0 })
    }
    const m = modelMap.get(key)!
    m.runs++
    m.tokens += r.tokensUsed
    m.duration += r.duration
    if (r.status === 'success') m.success++
    else m.failed++
  }
  const usageByModel = Array.from(modelMap.values()).map((m) => ({
    ...m,
    successRate: m.runs ? Math.round((m.success / m.runs) * 1000) / 10 : 100,
    avgDuration: m.runs ? Math.round(m.duration / m.runs) : 0,
    avgTokens: m.runs ? Math.round(m.tokens / m.runs) : 0,
  })).sort((a, b) => b.tokens - a.tokens)

  // Token usage by day and model (for stacked area chart)
  const tokensByDayModel: Array<{ date: string; total: number; models: Record<string, number> }> = []
  const modelNames = Array.from(modelMap.keys())
  for (let d = 13; d >= 0; d--) {
    const day = new Date(now - d * 86400000)
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
    const dayEnd = dayStart + 86400000
    const dayRuns = runs.filter((r) => {
      const t = r.createdAt.getTime()
      return t >= dayStart && t < dayEnd
    })
    const modelsObj: Record<string, number> = {}
    let total = 0
    for (const mn of modelNames) {
      const t = dayRuns.filter((r) => (r.model || FALLBACK_MODEL) === mn).reduce((s, r) => s + r.tokensUsed, 0)
      modelsObj[mn] = t
      total += t
    }
    tokensByDayModel.push({
      date: `${day.getMonth() + 1}/${day.getDate()}`,
      total,
      models: modelsObj,
    })
  }

  return withApiMetrics(req, NextResponse.json({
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
    usageByModel,
    tokensByDayModel,
    modelNames,
    routingLoad,
  }))
}
