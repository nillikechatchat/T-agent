import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { submitDailyPlanFeedback } from '@/lib/personal-daily-plan-feedback'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 })
  }
  const result = await submitDailyPlanFeedback(id, {
    dateKey: typeof body.dateKey === 'string' ? body.dateKey : '',
    action: typeof body.action === 'string' ? body.action : '',
    note: typeof body.note === 'string' ? body.note : '',
  })
  if (!result.ok) {
    if (result.reason === 'invalid') {
      return NextResponse.json({ error: 'dateKey 或 action 无效' }, { status: 400 })
    }
    return NextResponse.json({ error: '未找到当天的每日计划事件' }, { status: 404 })
  }
  return NextResponse.json({ item: result.item }, { status: 200 })
}
