import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { getDefaultToolGuard } from '@/lib/tool-guard'

export const dynamic = 'force-dynamic'

// DELETE /api/tool-guard/rules/[id] — 删除指定规则
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const { id } = await params
    const guard = await getDefaultToolGuard()
    await guard.removeRule(id)
    return NextResponse.json({ ok: true })
  } catch (e) {
    logger.error('工具规则操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具规则操作失败' }, { status: 500 })
  }
}

// PATCH /api/tool-guard/rules/[id] — 更新指定规则
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const { id } = await params
    const existing = await db.toolGuardRule.findUnique({ where: { id } })
    if (!existing) return NextResponse.json({ error: '未找到该规则' }, { status: 404 })

    const body = await req.json()
    const data: Record<string, unknown> = {}
    if (body.name !== undefined) data.name = String(body.name)
    if (body.description !== undefined) data.description = String(body.description)
    if (body.toolName !== undefined) data.toolName = String(body.toolName)
    if (body.pattern !== undefined) data.pattern = String(body.pattern)
    if (body.action !== undefined) data.action = String(body.action)
    if (body.reason !== undefined) data.reason = String(body.reason)
    if (body.enabled !== undefined) data.enabled = Boolean(body.enabled)
    if (body.priority !== undefined) data.priority = Number(body.priority)

    const rule = await db.toolGuardRule.update({ where: { id }, data })
    return NextResponse.json({ rule })
  } catch (e) {
    logger.error('工具规则操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具规则操作失败' }, { status: 500 })
  }
}
