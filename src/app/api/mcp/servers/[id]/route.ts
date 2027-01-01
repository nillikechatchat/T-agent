import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { validateMcpServerInput } from '@/lib/mcp-server-input'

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

    const parsed = await readJsonBody(req)
    if (!parsed.ok) return parsed.response
    const partial = validateMcpServerInput(parsed.body, { partial: true })
    if (!partial.ok) return NextResponse.json({ error: partial.error }, { status: 400 })

    const merged = {
      ...existing,
      ...partial.value,
    }
    const validated = validateMcpServerInput(merged)
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })

    // 仅写入白名单字段
    const data = {
      name: validated.value.name!,
      description: validated.value.description ?? '',
      transport: validated.value.transport!,
      command: validated.value.command ?? '',
      args: validated.value.args ?? '[]',
      url: validated.value.url ?? '',
      env: validated.value.env ?? '{}',
      enabled: validated.value.enabled ?? existing.enabled,
      autoConnect: validated.value.autoConnect ?? existing.autoConnect,
    }

    const server = await db.mcpServer.update({ where: { id }, data })
    return NextResponse.json({ server })
  } catch (e) {
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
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
    return NextResponse.json({ error: '操作失败' }, { status: 500 })
  }
}
