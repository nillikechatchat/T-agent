import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { mcpClientManager } from '@/lib/mcp-client'

export const dynamic = 'force-dynamic'

// GET /api/mcp/tools — 返回所有已连接 MCP 服务器的工具列表
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const tools = await mcpClientManager.listAllTools()
    return NextResponse.json({ tools })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
