// ====================================================
// 应用指标采集模块
// 收集运行时指标：请求计数、响应时间、错误率、资源使用
// 内存存储，适用于单实例；多实例可扩展为 Prometheus + Grafana
// ====================================================

// 指标数据结构
export interface Metrics {
  requestCount: number
  errorCount: number
  responseTimeSum: number
  responseTimeMax: number
  responseTimeMin: number
  statusCounts: Record<string, number>
  pathCounts: Record<string, number>
  startedAt: number
  lastUpdatedAt: number
  llmCallCount: number
  llmErrorCount: number
  llmTokenSum: number
  llmDurationSum: number
  llmModelCounts: Record<string, number>
}

export interface RequestMetricLabels {
  route?: string
  statusCode: number
  durationMs: number
}

const MAX_METRIC_KEYS = 200

// 全局指标实例
function createInitialMetrics(): Metrics {
  return {
    requestCount: 0,
    errorCount: 0,
    responseTimeSum: 0,
    responseTimeMax: 0,
    responseTimeMin: Infinity,
    statusCounts: {},
    pathCounts: {},
    startedAt: Date.now(),
    lastUpdatedAt: Date.now(),
    llmCallCount: 0,
    llmErrorCount: 0,
    llmTokenSum: 0,
    llmDurationSum: 0,
    llmModelCounts: {},
  }
}

const globalForMetrics = globalThis as unknown as {
  __tagentMetrics?: Metrics
}
const metrics: Metrics = globalForMetrics.__tagentMetrics ?? createInitialMetrics()
if (process.env.NODE_ENV !== 'production') {
  globalForMetrics.__tagentMetrics = metrics
}

// 获取指标快照
export function getMetrics(): Metrics & {
  uptime: number
  avgResponseTime: number
  errorRate: number
  avgLlmTokens: number
  avgLlmDuration: number
  llmErrorRate: number
  memoryUsage: NodeJS.MemoryUsage
} {
  const uptime = Date.now() - metrics.startedAt
  const avgResponseTime = metrics.requestCount > 0
    ? metrics.responseTimeSum / metrics.requestCount
    : 0
  const errorRate = metrics.requestCount > 0
    ? metrics.errorCount / metrics.requestCount
    : 0

  return {
    ...metrics,
    uptime,
    avgResponseTime,
    errorRate,
    memoryUsage: process.memoryUsage(),
    avgLlmTokens: metrics.llmCallCount > 0 ? metrics.llmTokenSum / metrics.llmCallCount : 0,
    avgLlmDuration: metrics.llmCallCount > 0 ? metrics.llmDurationSum / metrics.llmCallCount : 0,
    llmErrorRate: metrics.llmCallCount > 0 ? metrics.llmErrorCount / metrics.llmCallCount : 0,
  }
}

/**
 * 记录一次 LLM 调用指标
 */
export function recordLlmCall(options: {
  duration: number
  tokens: number
  model: string
  success: boolean
}): void {
  metrics.llmCallCount++
  metrics.llmTokenSum += options.tokens
  metrics.llmDurationSum += options.duration
  if (
    Object.prototype.hasOwnProperty.call(metrics.llmModelCounts, options.model) ||
    Object.keys(metrics.llmModelCounts).length < MAX_METRIC_KEYS
  ) {
    metrics.llmModelCounts[options.model] = (metrics.llmModelCounts[options.model] || 0) + 1
  }
  if (!options.success) {
    metrics.llmErrorCount++
  }
  metrics.lastUpdatedAt = Date.now()
}

/** Record one completed HTTP request without retaining raw URLs or identifiers. */
export function recordHttpRequest(options: RequestMetricLabels): void {
  const duration = Math.max(0, options.durationMs)
  const statusCode = options.statusCode
  const statusClass = `${Math.floor(statusCode / 100)}xx`
  metrics.requestCount++
  metrics.responseTimeSum += duration
  metrics.responseTimeMax = Math.max(metrics.responseTimeMax, duration)
  metrics.responseTimeMin = Math.min(metrics.responseTimeMin, duration)
  metrics.statusCounts[statusClass] = (metrics.statusCounts[statusClass] || 0) + 1
  if (statusCode >= 500) metrics.errorCount++

  const path = normalizeMetricRoute(options.route || 'unknown')
  if (
    Object.prototype.hasOwnProperty.call(metrics.pathCounts, path) ||
    Object.keys(metrics.pathCounts).length < MAX_METRIC_KEYS
  ) {
    metrics.pathCounts[path] = (metrics.pathCounts[path] || 0) + 1
  }
  metrics.lastUpdatedAt = Date.now()
}

export function normalizeMetricRoute(route: string): string {
  const path = route.split('?')[0] || 'unknown'
  return path
    .replace(/\/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, '/:id')
    .replace(/\/c[a-z0-9]{20,}(?=\/|$)/gi, '/:id')
    .replace(/\/\d+(?=\/|$)/g, '/:id')
    .replace(/\/[^/]{20,}(?=\/|$)/g, '/:id')
    .replace(/^(\/api\/(?:conversations|agents|tasks|workflows\/runs|sessions|memories|knowledge|providers\/custom))\/[^/]+/i, '$1/:id')
    .slice(0, 160)
}

/**
 * 重置指标（测试专用）
 */
export function resetMetrics(): void {
  metrics.requestCount = 0
  metrics.errorCount = 0
  metrics.responseTimeSum = 0
  metrics.responseTimeMax = 0
  metrics.responseTimeMin = Infinity
  metrics.statusCounts = {}
  metrics.pathCounts = {}
  metrics.startedAt = Date.now()
  metrics.lastUpdatedAt = Date.now()
  metrics.llmCallCount = 0
  metrics.llmErrorCount = 0
  metrics.llmTokenSum = 0
  metrics.llmDurationSum = 0
  metrics.llmModelCounts = {}
}

// ====================================================
// 系统健康检查
// ====================================================

export interface HealthCheckResult {
  status: 'healthy' | 'degraded' | 'unhealthy'
  checks: {
    database: { status: 'up' | 'down'; latency?: number; error?: string }
    memory: { status: 'up' | 'down'; usedMB: number; limitMB?: number }
    uptime: { status: 'up'; seconds: number }
    disk?: { status: 'up' | 'down'; error?: string }
  }
  version: string
  timestamp: string
}

// 执行健康检查
export async function performHealthCheck(): Promise<HealthCheckResult> {
  const checks: HealthCheckResult['checks'] = {
    database: { status: 'down' },
    memory: { status: 'up', usedMB: 0 },
    uptime: { status: 'up', seconds: 0 },
  }

  // 数据库检查
  try {
    const start = Date.now()
    const { db } = await import('@/lib/db')
    await db.$queryRaw`SELECT 1`
    checks.database = { status: 'up', latency: Date.now() - start }
  } catch (e) {
    checks.database = { status: 'down', error: (e as Error).message }
  }

  // 内存检查
  const memUsage = process.memoryUsage()
  const usedMB = Math.round(memUsage.heapUsed / 1024 / 1024)
  checks.memory = { status: 'up', usedMB }

  // 运行时间
  checks.uptime = { status: 'up', seconds: Math.floor((Date.now() - metrics.startedAt) / 1000) }

  // 综合状态
  const dbDown = checks.database.status === 'down'
  const status: HealthCheckResult['status'] = dbDown ? 'unhealthy' : 'healthy'

  // 获取版本号
  let version = 'unknown'
  try {
    const { PLATFORM_VERSION } = await import('@/lib/version')
    version = PLATFORM_VERSION
  } catch {}

  return {
    status,
    checks,
    version,
    timestamp: new Date().toISOString(),
  }
}
