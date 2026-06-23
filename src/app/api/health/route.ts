import { NextResponse } from 'next/server'
import { performHealthCheck } from '@/lib/metrics'

export const dynamic = 'force-dynamic'

// GET /api/health — 健康检查端点
// 用于负载均衡器/K8s 探针/监控系统
export async function GET() {
  try {
    const result = await performHealthCheck()
    const status = result.status === 'healthy' ? 200 : result.status === 'degraded' ? 200 : 503
    return NextResponse.json(result, { status })
  } catch (e) {
    return NextResponse.json(
      {
        status: 'unhealthy',
        error: (e as Error).message,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    )
  }
}
