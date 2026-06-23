import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { isMultiTenantEnabled, getCurrentTenantId, DEFAULT_TENANT_ID } from '@/lib/tenant'
import { PLATFORM_VERSION } from '@/lib/version'

export const dynamic = 'force-dynamic'

// GET /api/tenant — 获取当前租户信息
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const multiTenant = isMultiTenantEnabled()
  const tenantId = multiTenant ? getCurrentTenantId() : DEFAULT_TENANT_ID

  return NextResponse.json({
    multiTenantEnabled: multiTenant,
    tenantId,
    version: PLATFORM_VERSION,
    message: multiTenant
      ? '多租户模式已启用'
      : '单租户模式（默认租户）',
  })
}
