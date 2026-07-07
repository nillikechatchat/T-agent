import { NextRequest, NextResponse } from 'next/server'
import { isProviderConfigured } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/settings/providers — 返回自定义服务商配置状态
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  return NextResponse.json({ providers: { custom: await isProviderConfigured('custom') } })
}
