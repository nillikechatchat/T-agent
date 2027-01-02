import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getMetrics } from '@/lib/metrics'
import { withApiMetrics } from '@/lib/api-response-metrics'

export const dynamic = 'force-dynamic'

// GET /api/metrics — 应用指标采集端点
// 含全平台路径访问统计与模型用量，仅管理员可读取，避免跨租户运行时信息泄露
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') {
    return withApiMetrics(req, NextResponse.json({ error: '仅管理员可查看系统指标' }, { status: 403 }))
  }

  const metrics = getMetrics()
  return withApiMetrics(req, NextResponse.json(metrics))
}
