import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { mcpClientManager } from '@/lib/mcp-client'

export const dynamic = 'force-dynamic'

// POST /api/mcp/call — 调用 MCP 工具
// body: { serverId, toolName, args }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const body = await req.json()
    const { serverId, toolName, args } = body as {
      serverId?: string
      toolName?: string
      args?: Record<string, unknown>
    }

    if (!serverId) {
      return NextResponse.json({ error: 'serverId 必填' }, { status: 400 })
    }
    if (!toolName) {
      return NextResponse.json({ error: 'toolName 必填' }, { status: 400 })
    }

    const result = await mcpClientManager.callTool(serverId, toolName, args ?? {})
    return NextResponse.json({ result })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
