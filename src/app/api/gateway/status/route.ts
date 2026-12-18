import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getGatewayRuntimeSnapshot } from '@/lib/protocol-stack/gateway-policy'
import { withApiMetrics } from '@/lib/api-response-metrics'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') {
    return withApiMetrics(req, NextResponse.json({ error: '需要管理员权限', code: 'FORBIDDEN' }, { status: 403 }))
  }
  return withApiMetrics(req, NextResponse.json(getGatewayRuntimeSnapshot()))
}
