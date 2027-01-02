import { NextResponse } from 'next/server'
import { openapiSpec } from '@/lib/openapi'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/openapi.json — OpenAPI 3.0 规范（JSON 格式，仅管理员可读）
export async function GET(req: Request) {
  const session = await requireSession(req as never)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看完整 API 规范' }, { status: 403 })
  }
  return NextResponse.json(openapiSpec)
}
