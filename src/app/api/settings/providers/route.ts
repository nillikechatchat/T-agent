import { NextResponse } from 'next/server'
import { isProviderConfigured } from '@/lib/llm'

export const dynamic = 'force-dynamic'

// GET /api/settings/providers — 返回自定义服务商配置状态
export async function GET() {
  return NextResponse.json({ providers: { custom: await isProviderConfigured('custom') } })
}
