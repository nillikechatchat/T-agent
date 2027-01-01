import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { mcpClientManager } from '@/lib/mcp-client'
import { readJsonBody } from '@/lib/json-body'
import { validateMcpServerForConnection } from '@/lib/mcp-server-input'

export const dynamic = 'force-dynamic'

// POST /api/mcp/connect — 连接指定 MCP 服务器
// body: { id }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const parsed = await readJsonBody<{ id?: unknown }>(req)
    if (!parsed.ok) return parsed.response
    const { id } = parsed.body
    if (typeof id !== 'string' || !id.trim() || id.length > 200) {
      return NextResponse.json({ error: 'id 必填且不超过 200 字符' }, { status: 400 })
    }

    const server = await db.mcpServer.findUnique({ where: { id } })
    if (!server) return NextResponse.json({ error: '未找到 MCP 服务器' }, { status: 404 })
    const checked = validateMcpServerForConnection(server)
    if (!checked.ok) return NextResponse.json({ error: checked.error }, { status: 400 })
    // 种子化服务器默认 enabled=false，用户点击"连接"即视为按需启用（系统之美·单一职责）
    if (!server.enabled) {
      await db.mcpServer.update({ where: { id }, data: { enabled: true } })
    }

    let ok = false
    if (server.transport === 'stdio') {
      ok = await mcpClientManager.connectStdio(
        server.id, server.name, server.command!, checked.value.args, checked.value.env,
      )
    } else if (server.transport === 'http' || server.transport === 'sse' || server.transport === 'streamable-http') {
      ok = await mcpClientManager.connectHttp(server.id, server.name, checked.value.url!)
    }

    // 同步连接状态到 DB
    await mcpClientManager.syncToDb()

    if (!ok) {
      const conn = mcpClientManager.getConnection(server.id)
      return NextResponse.json({ error: conn?.lastError || '连接失败' }, { status: 502 })
    }

    return NextResponse.json({ ok: true, connection: mcpClientManager.getConnection(server.id) })
  } catch (e) {
    return NextResponse.json({ error: '连接失败' }, { status: 500 })
  }
}
