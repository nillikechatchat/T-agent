import { NextRequest, NextResponse } from 'next/server'
import { performHealthCheck } from '@/lib/metrics'
import { requireSession } from '@/lib/session-guard'
import type { HealthCheckResult } from '@/lib/metrics'

export const dynamic = 'force-dynamic'

// GET /api/health — 健康检查端点
// 用于负载均衡器/K8s 探针/监控系统
// 默认只返回聚合状态与运行指标；数据库原始错误可能含连接串/路径等敏感信息，
// 仅在管理员显式请求 ?detail=1 时下发，避免公网探针泄漏内部细节。
function toPublicResult(result: HealthCheckResult): HealthCheckResult {
  return {
    ...result,
    checks: {
      ...result.checks,
      database: {
        status: result.checks.database.status,
        ...(result.checks.database.latency !== undefined
          ? { latency: result.checks.database.latency }
          : {}),
      },
      ...(result.checks.disk
        ? { disk: { status: result.checks.disk.status } }
        : {}),
    },
  }
}

export async function GET(req: NextRequest) {
  const wantDetail = req.nextUrl.searchParams.get('detail') === '1'
  let includeDetail = false
  if (wantDetail) {
    const session = await requireSession(req)
    includeDetail = session.ok && session.role === 'admin'
  }
  try {
    const result = await performHealthCheck()
    const status = result.status === 'healthy' ? 200 : result.status === 'degraded' ? 200 : 503
    return NextResponse.json(includeDetail ? result : toPublicResult(result), { status })
  } catch {
    return NextResponse.json(
      {
        status: 'unhealthy',
        error: '健康检查执行失败',
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    )
  }
}
