import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { analyzeTrajectories, generateSkillProposal, validateSkill } from '@/lib/harness-evolution/skill-evolution'
import { TRACE_CATEGORIES } from '@/lib/harness-evolution/types'
import type { TraceCategory } from '@/lib/harness-evolution/types'

export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response
    const { searchParams } = new URL(req.url)
    const agentId = searchParams.get('agentId')
    const category = (searchParams.get('category') || 'general') as TraceCategory

    if (!agentId) {
      return Response.json({ error: 'agentId 必填' }, { status: 400 })
    }
    if (!TRACE_CATEGORIES.includes(category)) {
      return Response.json({ error: `无效分类，可选: ${TRACE_CATEGORIES.join(', ')}` }, { status: 400 })
    }

    const existingAgent = await db.agent.findUnique({ where: { id: agentId } })
    if (!existingAgent) {
      return Response.json({ error: '智能体不存在' }, { status: 404 })
    }
    if (session.role !== 'admin' && existingAgent.createdBy !== session.userId) {
      return Response.json({ error: '无权为该智能体生成提案' }, { status: 403 })
    }

    const analysis = await analyzeTrajectories(agentId, category)
    if (!analysis.meetsThreshold) {
      return Response.json({
        message: `轨迹数量不足（当前 ${analysis.total}，需要 ≥${analysis.minTrajectoryCount}），无法生成提案`,
        analysis: { total: analysis.total, successful: analysis.successful, failed: analysis.failed },
      })
    }

    const proposal = await generateSkillProposal(analysis, agentId)
    if (!proposal) {
      return Response.json({ message: '无可用轨迹生成提案', analysis: { total: analysis.total } })
    }

    const validation = await validateSkill(agentId, proposal)

    const saved = await db.skillProposal.create({
      data: {
        agentId,
        name: proposal.name,
        description: proposal.description,
        content: proposal.content,
        category: proposal.category,
        changeSummary: proposal.changeSummary,
        sourceTraceIds: JSON.stringify(proposal.sourceTraceIds),
        validationScore: validation.candidateScore,
        baselineScore: validation.baselineScore,
        regressionDetected: validation.regressionDetected,
        status: 'pending',
      },
    })

    return Response.json({
      proposal: {
        id: saved.id,
        name: saved.name,
        description: saved.description,
        category: saved.category,
        changeSummary: saved.changeSummary,
        validationScore: saved.validationScore,
        baselineScore: saved.baselineScore,
        regressionDetected: saved.regressionDetected,
        status: saved.status,
        createdAt: saved.createdAt?.toISOString(),
      },
      analysis: { total: analysis.total, successful: analysis.successful, failed: analysis.failed },
      message: `生成 1 条技能提案，基于 ${analysis.total} 条轨迹`,
    })
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 })
  }
}
