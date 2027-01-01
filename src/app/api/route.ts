import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { PLATFORM_VERSION } from '@/lib/version'

export const dynamic = 'force-dynamic'

// GET /api — API 索引
// 返回平台版本与常用端点导航，便于自描述与集成排查（需登录）。
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  return NextResponse.json({
    name: 'T-agent API',
    version: PLATFORM_VERSION,
    docs: '/api-docs',
    openapi: '/api/openapi.json',
    health: '/api/health',
    endpoints: {
      agents: '/api/agents',
      conversations: '/api/conversations',
      tasks: '/api/tasks',
      skills: '/api/skills',
      settings: '/api/settings',
      hitlPending: '/api/hitl/pending',
      hitlDecide: '/api/hitl/decide',
    },
    apiTokens: {
      list: '/api/account/api-tokens',
      create: '/api/account/api-tokens',
      revoke: '/api/account/api-tokens/{id}',
      auth: 'Authorization: Bearer <token>',
    },
  })
}
