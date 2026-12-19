import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// PATCH /api/mcp/servers/[id] — 更新 MCP 服务器配置
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const { id } = await params
    const existing = await db.mcpServer.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })

    const body = await req.json()
    const data: Record<string, unknown> = {}
    if (body.name !== undefined) data.name = String(body.name)
    if (body.description !== undefined) data.description = String(body.description)
    if (body.transport !== undefined) data.transport = String(body.transport)
    if (body.command !== undefined) data.command = String(body.command)
    if (body.args !== undefined) data.args = typeof body.args === 'string' ? body.args : JSON.stringify(body.args ?? [])
    if (body.url !== undefined) data.url = String(body.url)
    if (body.env !== undefined) data.env = typeof body.env === 'string' ? body.env : JSON.stringify(body.env ?? {})
    if (body.enabled !== undefined) data.enabled = Boolean(body.enabled)
    if (body.autoConnect !== undefined) data.autoConnect = Boolean(body.autoConnect)

    const server = await db.mcpServer.update({ where: { id }, data })
    return NextResponse.json({ server })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

// DELETE /api/mcp/servers/[id] — 删除 MCP 服务器
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const { id } = await params
    const existing = await db.mcpServer.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: '未找到' }, { status: 404 })

    await db.mcpServer.delete({ where: { id } })
    return NextResponse.json({ ok: true })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
