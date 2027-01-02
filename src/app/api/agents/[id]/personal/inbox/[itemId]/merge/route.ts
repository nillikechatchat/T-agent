import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { mergeInboxItems } from '@/lib/personal-inbox'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; itemId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, itemId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : ''
  if (!targetId) return NextResponse.json({ error: 'targetId 必填' }, { status: 400 })
  const result = await mergeInboxItems(id, itemId, targetId)
  if (!result.ok) {
    if (result.reason === 'invalid') {
      return NextResponse.json({ error: '不能将事件合并到自身' }, { status: 400 })
    }
    if (result.reason === 'target_closed') {
      return NextResponse.json({ error: '目标事件已完成或已归档，无法合并' }, { status: 409 })
    }
    return NextResponse.json({ error: '事件不存在' }, { status: 404 })
  }
  return NextResponse.json(result)
}
