import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { getDefaultToolGuard, type GuardAction } from '@/lib/tool-guard'

export const dynamic = 'force-dynamic'

const VALID_ACTIONS: GuardAction[] = ['allow', 'deny', 'approve', 'log']

// GET /api/tool-guard/rules — 返回所有工具安全规则
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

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
    const body = await req.json()
    const { name, toolName, pattern, action, reason, enabled, priority } = body

    // 校验必填字段
    if (!name || !toolName || !pattern || !action) {
      return NextResponse.json(
        { error: 'name, toolName, pattern, action 必填' },
        { status: 400 }
      )
    }
    if (!VALID_ACTIONS.includes(action)) {
      return NextResponse.json(
        { error: `action 必须是 ${VALID_ACTIONS.join('/')} 之一` },
        { status: 400 }
      )
    }

    const guard = await getDefaultToolGuard()
    await guard.addRule({
      name: String(name),
      toolName: String(toolName),
      pattern: String(pattern),
      action: action as GuardAction,
      reason: String(reason || ''),
      enabled: enabled !== undefined ? Boolean(enabled) : true,
      priority: typeof priority === 'number' ? priority : 100,
    })

    return NextResponse.json({ ok: true, rules: guard.getRules() }, { status: 201 })
  } catch (e) {
    logger.error('工具规则操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具规则操作失败' }, { status: 500 })
  }
}
