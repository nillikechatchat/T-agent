import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { executeEvolutionRun } from '@/lib/evolution/run-executor'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string; runId: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, runId } = await params
  if (!await requireAgentWriteAccess(id, session)) return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const result = await executeEvolutionRun(id, runId, session.userId)
  if (result.status === 'not_found') return NextResponse.json({ error: '未找到' }, { status: 404 })
  if (!result.executed) return NextResponse.json({ error: '该运行正在执行或已结束', run: result.run }, { status: 409 })
  return NextResponse.json(result)
}
