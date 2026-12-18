import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getMetrics } from '@/lib/metrics'
import { withApiMetrics } from '@/lib/api-response-metrics'

export const dynamic = 'force-dynamic'

// GET /api/metrics — 应用指标采集端点
// 需登录访问（生产环境可配置 API Key 或 Prometheus basic auth）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)

  const metrics = getMetrics()
  return withApiMetrics(req, NextResponse.json(metrics))
}
