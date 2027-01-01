import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { mcpRegistry } from '@/lib/mcp-v2/registry'
import { logger } from '@/lib/logger'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { searchParams } = new URL(req.url)
    const q = searchParams.get('q') || ''
    const category = searchParams.get('category') || undefined

    const servers = await mcpRegistry.search(q, category)
    return NextResponse.json({ servers, total: servers.length })
  } catch (e) {
    logger.error('MCP Registry 搜索失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: 'Registry 搜索失败' }, { status: 500 })
  }
}
