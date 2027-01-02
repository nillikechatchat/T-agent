import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { mcpRegistry } from '@/lib/mcp-v2/registry'
import { logger } from '@/lib/logger'

const MAX_MCP_SEARCH_QUERY_LENGTH = 120
const MAX_MCP_SEARCH_CATEGORY_LENGTH = 64

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { searchParams } = new URL(req.url)
    const q = (searchParams.get('q') || '').trim().slice(0, MAX_MCP_SEARCH_QUERY_LENGTH)
    const rawCategory = (searchParams.get('category') || '').trim()
    const category = rawCategory ? rawCategory.slice(0, MAX_MCP_SEARCH_CATEGORY_LENGTH) : undefined

    const servers = await mcpRegistry.search(q, category)
    return NextResponse.json({ servers, total: servers.length })
  } catch (e) {
    logger.error('MCP Registry 搜索失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: 'Registry 搜索失败' }, { status: 500 })
  }
}
