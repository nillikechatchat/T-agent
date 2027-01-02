import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { getDefaultToolGuard } from '@/lib/tool-guard'
import { readJsonBody } from '@/lib/json-body'
import { validateToolGuardRuleInput } from '@/lib/tool-guard-rule-input'

export const dynamic = 'force-dynamic'

// GET /api/tool-guard/rules — 返回所有工具安全规则
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '仅管理员可查看工具安全规则' }, { status: 403 })
  }

  try {
    const guard = await getDefaultToolGuard()
    const rules = guard.getRules()
    return NextResponse.json({ rules })
  } catch (e) {
    logger.error('工具规则操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具规则操作失败' }, { status: 500 })
  }
}

// POST /api/tool-guard/rules — 添加新的工具安全规则
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }

  try {
    const parsed = await readJsonBody<unknown>(req)
    if (!parsed.ok) return parsed.response
    const validated = validateToolGuardRuleInput(parsed.body)
    if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400 })
    const { name, toolName, pattern, action, reason, enabled, priority } = validated.value

    const guard = await getDefaultToolGuard()
    await guard.addRule({
      name: name!,
      toolName: toolName!,
      pattern: pattern!,
      action: action!,
      reason: reason || '',
      enabled: enabled ?? true,
      priority: priority ?? 100,
    })

    return NextResponse.json({ ok: true, rules: guard.getRules() }, { status: 201 })
  } catch (e) {
    logger.error('工具规则操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具规则操作失败' }, { status: 500 })
  }
}
