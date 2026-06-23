// ====================================================
// 应用指标采集模块
// 收集运行时指标：请求计数、响应时间、错误率、资源使用
// 内存存储，适用于单实例；多实例可扩展为 Prometheus + Grafana
// ====================================================

import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('metrics')

// 指标数据结构
interface Metrics {
  // 请求计数
  requestCount: number
  errorCount: number
  // 响应时间（毫秒）
  responseTimeSum: number
  responseTimeMax: number
  responseTimeMin: number
  // 按状态码分类
  statusCounts: Record<string, number>
  // 按路径分类的请求数
  pathCounts: Record<string, number>
  // 启动时间
  startedAt: number
  // 最后更新时间
  lastUpdatedAt: number
}

// 全局指标实例
const metrics: Metrics = {
  requestCount: 0,
  errorCount: 0,
  responseTimeSum: 0,
  responseTimeMax: 0,
  responseTimeMin: Infinity,
  statusCounts: {},
  pathCounts: {},
  startedAt: Date.now(),
  lastUpdatedAt: Date.now(),
}

// 记录请求
export function recordRequest(
  method: string,
  path: string,
  status: number,
  durationMs: number
): void {
  metrics.requestCount++
  metrics.responseTimeSum += durationMs
  if (durationMs > metrics.responseTimeMax) metrics.responseTimeMax = durationMs
  if (durationMs < metrics.responseTimeMin) metrics.responseTimeMin = durationMs

  const statusKey = `${Math.floor(status / 100)}xx`
  metrics.statusCounts[statusKey] = (metrics.statusCounts[statusKey] || 0) + 1

  if (status >= 400) {
    metrics.errorCount++
  }

  // 路径计数（简化路径，避免参数化路径导致 key 爆炸）
  const simplifiedPath = path.replace(/\/[a-zA-Z0-9_-]{20,}/g, '/:id')
  const pathKey = `${method} ${simplifiedPath}`
  metrics.pathCounts[pathKey] = (metrics.pathCounts[pathKey] || 0) + 1

  metrics.lastUpdatedAt = Date.now()
}

// 获取指标快照
export function getMetrics(): Metrics & {
  uptime: number
  avgResponseTime: number
  errorRate: number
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
  }
}

// 重置指标（谨慎使用）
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
  logger.info('指标已重置')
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
