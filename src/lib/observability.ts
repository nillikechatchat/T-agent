// ====================================================
// 全链路可观测引擎
// 追踪 Agent 执行链路：LLM 调用、工具调用、Token 消耗
// ====================================================

import { db } from '@/lib/db'
import { logger } from '@/lib/logger'

// ====================================================
// 类型定义
// ====================================================

export type SpanType = 'llm' | 'tool' | 'agent' | 'user_input'
export type TraceStatus = 'running' | 'completed' | 'failed'

export interface TraceSpan {
  spanId: string
  parentSpanId?: string
  type: SpanType
  name: string
  startTime: number
  endTime?: number
  attributes: Record<string, unknown>
}

export interface TraceFilter {
  agentId?: string
  userId?: string
  status?: TraceStatus
  startTime?: number
  endTime?: number
  page?: number
  pageSize?: number
}

export interface AggregatedMetrics {
  totalTraces: number
  totalTokens: number
  totalCost: number
  avgDuration: number
  successRate: number
  byAgent: Array<{ agentId: string; agentName: string; traces: number; tokens: number; cost: number }>
  byModel: Array<{ model: string; traces: number; tokens: number; cost: number }>
}

// ====================================================
// 内存中的活跃 Trace 缓存
// ====================================================

const activeTraces = new Map<string, { traceId: string; agentId: string; userId: string; input: string; startTime: number; spans: TraceSpan[] }>()

// ====================================================
// 核心 API
// ====================================================

export function startTrace(agentId: string, userId: string, input: string): string {
  const traceId = `trace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  activeTraces.set(traceId, {
    traceId,
    agentId,
    userId,
    input,
    startTime: Date.now(),
    spans: [],
  })
  logger.debug('Trace 开始', { traceId, agentId })
  return traceId
}

export function addSpan(traceId: string, span: Omit<TraceSpan, 'spanId'> & { spanId?: string }): void {
  const trace = activeTraces.get(traceId)
  if (!trace) return

  const fullSpan: TraceSpan = {
    ...span,
    spanId: span.spanId || `span_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
  }
  trace.spans.push(fullSpan)
}

export async function endTrace(traceId: string, output: string, status: TraceStatus = 'completed'): Promise<void> {
  const trace = activeTraces.get(traceId)
  if (!trace) return

  const duration = Date.now() - trace.startTime
  const totalTokens = trace.spans.reduce((sum, s) => {
    return sum + ((s.attributes['llm.tokens.input'] as number) || 0) + ((s.attributes['llm.tokens.output'] as number) || 0)
  }, 0)
  const totalCost = trace.spans.reduce((sum, s) => {
    return sum + ((s.attributes['cost.usd'] as number) || 0)
  }, 0)

  try {
    await db.observabilityTrace.create({
      data: {
        traceId: trace.traceId,
        agentId: trace.agentId,
        userId: trace.userId,
        input: trace.input,
        output,
        totalTokens,
        totalCost,
        duration,
        status,
        spans: JSON.stringify(trace.spans),
      },
    })
    logger.info('Trace 完成', { traceId, agentId: trace.agentId, duration, totalTokens, status })
  } catch (e) {
    logger.error('Trace 写入失败', { traceId, error: (e as Error).message })
  }

  activeTraces.delete(traceId)
}

export async function queryTraces(filter: TraceFilter) {
  const { agentId, userId, status, startTime, endTime, page = 1, pageSize = 20 } = filter

  const where: Record<string, unknown> = {}
  if (agentId) where.agentId = agentId
  if (userId) where.userId = userId
  if (status) where.status = status
  if (startTime || endTime) {
    where.createdAt = {} as Record<string, Date>
    if (startTime) (where.createdAt as Record<string, Date>).gte = new Date(startTime)
    if (endTime) (where.createdAt as Record<string, Date>).lte = new Date(endTime)
  }

  const [traces, total] = await Promise.all([
    db.observabilityTrace.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.observabilityTrace.count({ where }),
  ])

  return { traces, total, page, pageSize, totalPages: Math.ceil(total / pageSize) }
}

export async function getAggregatedMetrics(filter: Omit<TraceFilter, 'page' | 'pageSize'>): Promise<AggregatedMetrics> {
  const { agentId, userId, startTime, endTime } = filter

  const where: Record<string, unknown> = {}
  if (agentId) where.agentId = agentId
  if (userId) where.userId = userId
  if (startTime || endTime) {
    where.createdAt = {} as Record<string, Date>
    if (startTime) (where.createdAt as Record<string, Date>).gte = new Date(startTime)
    if (endTime) (where.createdAt as Record<string, Date>).lte = new Date(endTime)
  }

  const traces = await db.observabilityTrace.findMany({ where })

  const totalTraces = traces.length
  const totalTokens = traces.reduce((sum: number, t: { totalTokens: number }) => sum + t.totalTokens, 0)
  const totalCost = traces.reduce((sum: number, t: { totalCost: number }) => sum + t.totalCost, 0)
  const avgDuration = totalTraces > 0 ? traces.reduce((sum: number, t: { duration: number }) => sum + t.duration, 0) / totalTraces : 0
  const successCount = traces.filter((t: { status: string }) => t.status === 'completed').length
  const successRate = totalTraces > 0 ? (successCount / totalTraces) * 100 : 0

  // 按智能体聚合
  const byAgentMap = new Map<string, { traces: number; tokens: number; cost: number }>()
  for (const t of traces as Array<{ agentId: string; totalTokens: number; totalCost: number }>) {
    const entry = byAgentMap.get(t.agentId) || { traces: 0, tokens: 0, cost: 0 }
    entry.traces++
    entry.tokens += t.totalTokens
    entry.cost += t.totalCost
    byAgentMap.set(t.agentId, entry)
  }
  const byAgent = Array.from(byAgentMap.entries()).map(([agentId, data]) => ({ agentId, agentName: agentId, ...data }))

  return { totalTraces, totalTokens, totalCost, avgDuration, successRate, byAgent, byModel: [] }
}
