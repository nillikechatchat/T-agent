import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { publishSkill } from '@/lib/harness-evolution/skill-evolution'
import { requireSession } from '@/lib/session-guard'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response
    const { id } = await params

    const proposal = await db.skillProposal.findUnique({ where: { id } })
    if (!proposal) return NextResponse.json({ error: '提案不存在' }, { status: 404 })
    if (!await requireAgentWriteAccess(proposal.agentId, session)) return NextResponse.json({ error: '无权操作该智能体的提案' }, { status: 403 })
    if (proposal.status !== 'pending') return NextResponse.json({ error: '提案已处理' }, { status: 400 })

    let sourceTraceIds: string[] = []
    try { sourceTraceIds = JSON.parse(proposal.sourceTraceIds || '[]') } catch {}
    const evolved = await publishSkill(
      proposal.agentId,
      {
        name: proposal.name,
        description: proposal.description,
        content: proposal.content,
        category: proposal.category as never,
        changeSummary: proposal.changeSummary,
        sourceTraceIds,
      },
      {
        skillId: '',
        baselineScore: proposal.baselineScore,
        candidateScore: proposal.validationScore,
        regressionDetected: proposal.regressionDetected,
        forgettingDetected: false,
        evidence: [],
      },
    )
    if (!evolved) return NextResponse.json({ error: '提案未通过回归门禁，不能发布' }, { status: 409 })

    const existing = await db.skill.findFirst({ where: { name: proposal.name } })
    let skillId = existing?.id
    if (existing) {
      const versionParts = existing.version.split('.').map(Number)
      versionParts[2] = (versionParts[2] || 0) + 1
      const newVersion = versionParts.join('.')
      await db.skill.update({
        where: { id: existing.id },
        data: {
          description: proposal.description,
          content: proposal.content,
          category: proposal.category,
          version: newVersion,
        },
      })
    } else {
      const created = await db.skill.create({
        data: {
          name: proposal.name,
          description: proposal.description,
          content: proposal.content,
          category: proposal.category,
          tags: proposal.changeSummary,
          tools: '[]',
          enabled: true,
          version: '1.0.0',
          isBuiltin: false,
        },
      })
      skillId = created.id
    }

    if (skillId) {
      await db.agentSkill.upsert({
        where: { agentId_skillId: { agentId: proposal.agentId, skillId } },
        create: { agentId: proposal.agentId, skillId, enabled: true },
        update: { enabled: true },
      })
    }

    await db.skillProposal.update({ where: { id }, data: { status: 'approved' } })

    return NextResponse.json({ ok: true, action: existing ? 'updated' : 'created', name: proposal.name, evolvedSkillId: evolved.id, skillId })
  } catch (e) {
    logger.error('批准进化提案失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '批准进化提案失败' }, { status: 500 })
  }
}
