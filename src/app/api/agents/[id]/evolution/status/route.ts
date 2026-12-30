import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { listSkills } from '@/lib/harness-evolution/skill-evolution'
import { getMemoryTierStats } from '@/lib/harness-evolution/memory-manager'
import { getMetaSkillConfig } from '@/lib/harness-evolution/meta-skill'
import { getFlywheelDecision } from '@/lib/evolution/flywheel'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const [skills, memoryTiers, metaConfig, activeCases, pendingCandidates, pendingReleases, recentRuns, flywheel] = await Promise.all([
    listSkills(id),
    getMemoryTierStats(id),
    getMetaSkillConfig(id),
    db.evaluationCase.count({ where: { agentId: id, status: 'active' } }),
    db.evaluationCandidate.count({ where: { agentId: id, status: 'pending' } }),
    db.evolutionRelease.count({ where: { agentId: id, status: 'pending_approval' } }),
    db.evolutionRun.findMany({ where: { agentId: id }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, status: true, targetCategory: true, createdAt: true, completedAt: true } }),
    getFlywheelDecision(id),
  ])
  return NextResponse.json({ skills, memoryTiers, metaConfig, rsi: { activeCases, pendingCandidates, pendingReleases, recentRuns }, flywheel })
}
