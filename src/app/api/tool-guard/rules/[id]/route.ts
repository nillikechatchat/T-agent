import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { getDefaultToolGuard } from '@/lib/tool-guard'
import { readJsonBody } from '@/lib/json-body'
import { validateToolGuardRuleInput } from '@/lib/tool-guard-rule-input'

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

    const parsed = await readJsonBody<unknown>(req)
    if (!parsed.ok) return parsed.response
    const validated = validateToolGuardRuleInput(parsed.body, { partial: true })
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
    const data: Record<string, unknown> = validated.value

    const rule = await db.toolGuardRule.update({ where: { id }, data })
    return NextResponse.json({ rule })
  } catch (e) {
    logger.error('工具规则操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具规则操作失败' }, { status: 500 })
  }
}
