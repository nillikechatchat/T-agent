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
export type TraceStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'timed_out'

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
  model?: string
  workflow?: string
  tool?: string
  mcpServer?: string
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

interface ActiveTraceEntry {
  traceId: string
  agentId: string
  userId: string
  input: string
  startTime: number
  spans: TraceSpan[]
}

const MAX_ACTIVE_TRACES = 500
const ACTIVE_TRACE_TTL_MS = 30 * 60_000

const globalForObs = globalThis as unknown as {
  __tagentActiveTraces?: Map<string, ActiveTraceEntry>
}
const activeTraces = globalForObs.__tagentActiveTraces ?? new Map<string, ActiveTraceEntry>()
if (process.env.NODE_ENV !== 'production') {
  globalForObs.__tagentActiveTraces = activeTraces
}

function pruneStaleTraces(now = Date.now()): void {
  if (activeTraces.size === 0) return
  for (const [id, entry] of activeTraces) {
    if (now - entry.startTime > ACTIVE_TRACE_TTL_MS) {
      activeTraces.delete(id)
    }
  }
  while (activeTraces.size >= MAX_ACTIVE_TRACES) {
    const oldestKey = activeTraces.keys().next().value
    if (!oldestKey) break
    activeTraces.delete(oldestKey)
  }
}

// ====================================================
// 核心 API
// ====================================================

export function startTrace(agentId: string, userId: string, input: string, traceId = `trace_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`): string {
  pruneStaleTraces()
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
    return sum
      + ((s.attributes['gen_ai.usage.input_tokens'] as number) || (s.attributes['llm.tokens.input'] as number) || 0)
      + ((s.attributes['gen_ai.usage.output_tokens'] as number) || (s.attributes['llm.tokens.output'] as number) || 0)
  }, 0)
  const totalCost = trace.spans.reduce((sum, s) => {
    return sum + ((s.attributes['cost.usd'] as number) || 0)
  }, 0)

  try {
    const rootSpan = trace.spans.find((span) => !span.parentSpanId)
    await Promise.all([
      db.observabilityTrace.create({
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
          rootSpanId: rootSpan?.spanId || '',
          spans: JSON.stringify(trace.spans),
        },
      }),
      trace.spans.length > 0
        ? db.telemetrySpan.createMany({
            data: trace.spans.map((span) => ({
              spanId: span.spanId,
              traceId: trace.traceId,
              parentSpanId: span.parentSpanId || '',
              kind: span.name,
              status: span.endTime ? status : 'running',
              startedAt: new Date(span.startTime),
              endedAt: span.endTime ? new Date(span.endTime) : null,
              attributesJson: JSON.stringify(span.attributes),
              errorCategory: status === 'failed' ? 'execution_error' : '',
            })),
          })
        : Promise.resolve(),
    ])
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

  const traces = await db.observabilityTrace.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * pageSize,
    take: pageSize,
  })

  const filteredTraces = traces.filter((trace: { spans: string }) => {
    let spans: TraceSpan[] = []
    try {
      const parsed = JSON.parse(trace.spans || '[]')
      spans = Array.isArray(parsed) ? (parsed as TraceSpan[]) : []
    } catch {
      spans = []
    }
    const attributes = spans.flatMap((span) => Object.entries(span.attributes || {}).map(([key, value]) => `${key}:${String(value)}`))
    return (!filter.model || attributes.some((value) => value.includes(`gen_ai.request.model:${filter.model}`)))
      && (!filter.workflow || attributes.some((value) => value.includes(`t_agent.workflow.id:${filter.workflow}`)))
      && (!filter.tool || attributes.some((value) => value.includes(`tool.name:${filter.tool}`)))
      && (!filter.mcpServer || attributes.some((value) => value.includes(`server:${filter.mcpServer}`)))
  })
  return { traces: filteredTraces, total: filteredTraces.length, page, pageSize, totalPages: Math.ceil(filteredTraces.length / pageSize) }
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

  const traces = await db.observabilityTrace.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: 5000,
    select: {
      agentId: true,
      totalTokens: true,
      totalCost: true,
      duration: true,
      status: true,
    },
  })

  const totalTraces = traces.length
  let totalTokens = 0
  let totalCost = 0
  let durationSum = 0
  let successCount = 0
  const byAgentMap = new Map<string, { traces: number; tokens: number; cost: number }>()

  for (const t of traces as Array<{ agentId: string; totalTokens: number; totalCost: number; duration: number; status: string }>) {
    totalTokens += t.totalTokens
    totalCost += t.totalCost
    durationSum += t.duration
    if (t.status === 'completed') successCount++

    const entry = byAgentMap.get(t.agentId) || { traces: 0, tokens: 0, cost: 0 }
    entry.traces++
    entry.tokens += t.totalTokens
    entry.cost += t.totalCost
    byAgentMap.set(t.agentId, entry)
  }

  const avgDuration = totalTraces > 0 ? durationSum / totalTraces : 0
  const successRate = totalTraces > 0 ? (successCount / totalTraces) * 100 : 0
  const byAgent = Array.from(byAgentMap.entries()).map(([agentId, data]) => ({ agentId, agentName: agentId, ...data }))

  return { totalTraces, totalTokens, totalCost, avgDuration, successRate, byAgent, byModel: [] }
}
