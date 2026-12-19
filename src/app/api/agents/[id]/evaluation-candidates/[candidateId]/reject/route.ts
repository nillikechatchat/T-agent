import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { rejectEvaluationCandidate } from '@/lib/evolution/evaluation-dataset'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; candidateId: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, candidateId } = await params
  if (!await requireAgentWriteAccess(id, session)) return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  const rejected = await rejectEvaluationCandidate(id, candidateId)
  if (!rejected) return NextResponse.json({ error: '候选不存在或已处理' }, { status: 409 })
  return NextResponse.json({ ok: true })
}
