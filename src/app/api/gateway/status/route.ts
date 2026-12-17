import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getGatewayRuntimeSnapshot } from '@/lib/protocol-stack/gateway-policy'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限', code: 'FORBIDDEN' }, { status: 403 })
  }
  return NextResponse.json(getGatewayRuntimeSnapshot())
}
