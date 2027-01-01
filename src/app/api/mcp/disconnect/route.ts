import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { mcpClientManager } from '@/lib/mcp-client'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/mcp/disconnect — 断开指定 MCP 服务器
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

    await mcpClientManager.disconnect(id)
    // 同步状态到 DB
    await mcpClientManager.syncToDb()

    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
  }
}
