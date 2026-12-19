import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { mcpClientManager } from '@/lib/mcp-client'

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
    const body = await req.json()
    const { id } = body as { id?: string }

    if (!id) {
      return NextResponse.json({ error: 'id 必填' }, { status: 400 })
    }

    const server = await db.mcpServer.findUnique({ where: { id } })
    if (!server) return NextResponse.json({ error: '未找到 MCP 服务器' }, { status: 404 })
    // 种子化服务器默认 enabled=false，用户点击"连接"即视为按需启用（系统之美·单一职责）
    if (!server.enabled) {
      await db.mcpServer.update({ where: { id }, data: { enabled: true } })
    }

    let ok = false
    if (server.transport === 'stdio') {
      // 解析 args 列表
      let args: string[] = []
      try {
        const parsed = JSON.parse(server.args)
        if (Array.isArray(parsed)) args = parsed.map((a) => String(a))
      } catch {
        args = []
      }
      // 解析 env 对象
      let env: Record<string, string> | undefined
      try {
        const parsed = JSON.parse(server.env)
        if (parsed && typeof parsed === 'object') env = parsed as Record<string, string>
      } catch {
        env = undefined
      }

      if (!server.command) {
        return NextResponse.json({ error: 'stdio 模式缺少 command' }, { status: 400 })
      }
      ok = await mcpClientManager.connectStdio(server.id, server.name, server.command, args, env)
    } else if (server.transport === 'http' || server.transport === 'sse' || server.transport === 'streamable-http') {
      if (!server.url) {
        return NextResponse.json({ error: `${server.transport} 模式缺少 url` }, { status: 400 })
      }
      ok = await mcpClientManager.connectHttp(server.id, server.name, server.url)
    } else {
      return NextResponse.json({ error: `不支持的传输方式: ${server.transport}` }, { status: 400 })
    }

    // 同步连接状态到 DB
    await mcpClientManager.syncToDb()

    if (!ok) {
      const conn = mcpClientManager.getConnection(server.id)
      return NextResponse.json({ error: conn?.lastError || '连接失败' }, { status: 502 })
    }

    return NextResponse.json({ ok: true, connection: mcpClientManager.getConnection(server.id) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
