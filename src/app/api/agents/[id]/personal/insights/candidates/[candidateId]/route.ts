import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import {
  parsePersonalCandidateAction,
  reviewPersonalCandidate,
} from '@/lib/personal-candidate-review'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; candidateId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, candidateId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const action = parsePersonalCandidateAction(body?.action)
  if (!action) {
    return NextResponse.json({ error: 'action 必须是 accept 或 reject' }, { status: 400 })
  }
  const result = await reviewPersonalCandidate({
    agentId: id,
    candidateId,
    action,
    actor: session.userId,
  })
  if (!result.ok) {
    return NextResponse.json({ error: '候选不存在或已处理' }, { status: 409 })
  }
  return NextResponse.json(result, { status: 200 })
}
