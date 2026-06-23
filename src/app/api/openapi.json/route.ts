import { NextResponse } from 'next/server'
import { openapiSpec } from '@/lib/openapi'

export const dynamic = 'force-dynamic'

// GET /api/openapi.json — OpenAPI 3.0 规范（JSON 格式）
export async function GET() {
  return NextResponse.json(openapiSpec)
}
