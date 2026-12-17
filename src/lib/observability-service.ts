import { db } from '@/lib/db'
import { getAggregatedMetrics, queryTraces, type TraceFilter } from '@/lib/observability'

export const ALLOWED_TRACE_FILTERS = ['startTime', 'endTime', 'agentId', 'model', 'workflow', 'tool', 'mcpServer', 'status', 'userId']
const SENSITIVE_FILTER_PATTERN = /api[_-]?key|authorization|cookie|password|secret|credential|email|phone|address|token/i

export function validateTraceFilters(filters: Iterable<string>): string[] {
  return [...filters].filter((filter) => SENSITIVE_FILTER_PATTERN.test(filter) || !ALLOWED_TRACE_FILTERS.includes(filter))
}

function percentile(values: number[], ratio: number): number {
  if (values.length === 0) return 0
  const index = Math.min(values.length - 1, Math.max(0, Math.ceil(values.length * ratio) - 1))
  return [...values].sort((left, right) => left - right)[index]
}

export interface SloWindow {
  window: string
  requestCount: number
  successRate: number
  p50Latency: number
  p95Latency: number
  totalTokens: number
  totalCost: number
  toolFailureRate: number
  queueBacklog: number
}

export async function getSloMetrics(userId?: string, isAdmin = false, now = Date.now()): Promise<SloWindow[]> {
  const queueBacklog = await db.telemetryExportJob.count({ where: { status: { in: ['pending', 'processing', 'dead_letter'] } } })
  return Promise.all([
    ['5m', 5 * 60_000], ['1h', 60 * 60_000], ['24h', 24 * 60 * 60_000],
  ].map(async ([window, duration]) => {
    const traces = await db.observabilityTrace.findMany({
      where: {
        createdAt: { gte: new Date(now - Number(duration)) },
        ...(!isAdmin && userId ? { userId } : {}),
      },
    })
    const spans = await db.telemetrySpan.findMany({ where: { traceId: { in: traces.map((trace) => trace.traceId) }, kind: 'tool.execute' } })
    const successful = traces.filter((trace) => trace.status === 'completed').length
    return {
      window: String(window),
      requestCount: traces.length,
      successRate: traces.length ? successful / traces.length : 1,
      p50Latency: percentile(traces.map((trace) => trace.duration), 0.5),
      p95Latency: percentile(traces.map((trace) => trace.duration), 0.95),
      totalTokens: traces.reduce((total, trace) => total + trace.totalTokens, 0),
      totalCost: traces.reduce((total, trace) => total + trace.totalCost, 0),
      toolFailureRate: spans.length ? spans.filter((span) => span.status === 'failed').length / spans.length : 0,
      queueBacklog,
    }
  }))
}

export async function evaluateSloAlerts(now = Date.now(), dailyBudget = Number(process.env.OBSERVABILITY_DAILY_BUDGET || 0)): Promise<SloWindow[]> {
  const metrics = await getSloMetrics(undefined, true, now)
  const fiveMinutes = metrics.find((metric) => metric.window === '5m')!
  const daily = metrics.find((metric) => metric.window === '24h')!
  const rules = [
    { signal: 'error_rate', window: '5m', severity: 'critical', threshold: 0.02, observedValue: 1 - fiveMinutes.successRate },
    { signal: 'p95_latency_ms', window: '5m', severity: 'warning', threshold: 15_000, observedValue: fiveMinutes.p95Latency },
    { signal: 'daily_cost', window: '24h', severity: 'warning', threshold: dailyBudget * 0.8, observedValue: daily.totalCost },
  ]
  for (const rule of rules) {
    if (rule.threshold > 0 && rule.observedValue >= rule.threshold) {
      const duplicate = await db.sloAlert.findFirst({
        where: { signal: rule.signal, window: rule.window, status: 'open' },
        select: { id: true },
      }).catch(() => null)
      if (!duplicate) await db.sloAlert.create({ data: rule })
    }
  }
  return metrics
}

export async function getTraceAnalytics(filter: TraceFilter, viewer: { userId: string; role: string }) {
  const visibleFilter = { ...filter, userId: viewer.role === 'admin' ? filter.userId : viewer.userId }
  const [result, metrics, queue] = await Promise.all([
    queryTraces(visibleFilter),
    getAggregatedMetrics(visibleFilter),
    db.telemetryExportJob.groupBy({ by: ['status'], _count: { _all: true } }),
  ])
  return { ...result, metrics, queueHealth: queue }
}

export async function getTraceDetail(traceId: string, viewer: { userId: string; role: string }) {
  const trace = await db.observabilityTrace.findUnique({ where: { traceId } })
  if (!trace || (viewer.role !== 'admin' && trace.userId !== viewer.userId)) return null
  const spans = await db.telemetrySpan.findMany({ where: { traceId }, orderBy: { startedAt: 'asc' } })
  await db.telemetryAccessAudit.create({ data: { userId: viewer.userId, traceId } })
  return { trace, spans }
}
