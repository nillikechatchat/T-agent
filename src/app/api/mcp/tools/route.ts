import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { mcpClientManager } from '@/lib/mcp-client'

export const dynamic = 'force-dynamic'

// GET /api/mcp/tools — 返回所有已连接 MCP 服务器的工具列表
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看已连接 MCP 工具列表' }, { status: 403 })
  }

  try {
    const tools = await mcpClientManager.listAllTools()
    return NextResponse.json({ tools })
  } catch (e) {
    logger.error('工具调用失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具调用失败' }, { status: 500 })
  }
}
