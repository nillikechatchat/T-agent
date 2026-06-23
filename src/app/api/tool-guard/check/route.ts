import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { getDefaultToolGuard } from '@/lib/tool-guard'

export const dynamic = 'force-dynamic'

// POST /api/tool-guard/check — 检查工具调用是否被允许
// 请求体: { toolName: string, args: Record<string, unknown> }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const body = await req.json()
    const { toolName, args } = body

    if (!toolName) {
      return NextResponse.json({ error: 'toolName 必填' }, { status: 400 })
    }

    const guard = await getDefaultToolGuard()
    const result = await guard.check(String(toolName), (args || {}) as Record<string, unknown>)
    return NextResponse.json({ result })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
