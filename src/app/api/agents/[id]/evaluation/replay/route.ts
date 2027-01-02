import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'
import { runEvaluationReplay } from '@/lib/evolution/replay-runner'
import { hermesChat } from '@/lib/hermes'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// 回放评估案例并输出确定性断言报告（用于候选配置发布前回归）
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const parsed = await readJsonBody(req, MAX_BODY_BYTES)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const category = typeof body.category === 'string' ? body.category : undefined
  const limit = typeof body.limit === 'number' ? Math.min(body.limit, 50) : 20

  const report = await runEvaluationReplay({
    agentId: id,
    category,
    limit,
    executor: async (input, context) => {
      const result = await hermesChat(
        [{ role: 'user', content: input }],
        { agentId: context.agentId, userId: session.userId }
      )
      return {
        output: result.reply,
        tokensUsed: result.totalTokens,
      }
    },
  })

  return NextResponse.json(report)
}
