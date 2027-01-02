import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getDefaultToolGuard } from '@/lib/tool-guard'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'
import { isBoundedToolArgs, MAX_TOOL_ARGS_BYTES, MAX_TOOL_NAME_LENGTH } from '@/lib/tool-call-input'
import { rateLimit } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

// POST /api/tool-guard/check — 检查工具调用是否被允许
// 请求体: { toolName: string, args: Record<string, unknown> }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const limited = await rateLimit(`tool-guard:${session.userId}`, { max: 120, windowMs: 60_000 })
  if (limited) return limited

  try {
    const parsed = await readJsonBody<{ toolName?: unknown; args?: unknown }>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { toolName, args } = body

    if (typeof toolName !== 'string' || !toolName.trim() || toolName.length > MAX_TOOL_NAME_LENGTH) {
      return NextResponse.json({ error: `toolName 必填且不超过 ${MAX_TOOL_NAME_LENGTH} 字` }, { status: 400 })
    }
    if (!isBoundedToolArgs(args)) {
      return NextResponse.json({
        error: `args 必须是对象且不超过 ${Math.floor(MAX_TOOL_ARGS_BYTES / 1024)}KB`,
      }, { status: 400 })
    }

    const guard = await getDefaultToolGuard()
    const result = await guard.check(toolName, (args || {}) as Record<string, unknown>)
    return NextResponse.json({ result })
  } catch (e) {
    logger.error('工具守卫检查失败', { userId: session.userId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工具守卫检查失败' }, { status: 500 })
  }
}
