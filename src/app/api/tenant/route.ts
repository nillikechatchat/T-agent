import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { PLATFORM_VERSION } from '@/lib/version'

export const dynamic = 'force-dynamic'

// GET /api/tenant — 部署形态说明
//
// 当前版本不实现多租户：数据隔离按 createdBy（用户）与 agentId（智能体）两个维度实施。
// 该端点仅用于向集成方说明部署形态，避免误以为存在 tenantId 级隔离。
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  return NextResponse.json({
    multiTenantEnabled: false,
    isolation: ['createdBy', 'agentId'],
    version: PLATFORM_VERSION,
    message: '单实例部署：数据按用户（createdBy）与智能体（agentId）隔离，未实现 tenantId 行级隔离',
  })
}
