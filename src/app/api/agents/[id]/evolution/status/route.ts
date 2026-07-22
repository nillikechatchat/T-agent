import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { listSkills, getSkillById, archiveSkill } from '@/lib/harness-evolution/skill-evolution'
import { getMemoryTierStats, rebalanceMemories } from '@/lib/harness-evolution/memory-manager'
import { getMetaSkillConfig, updateMetaSkillConfig } from '@/lib/harness-evolution/meta-skill'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const [skills, memoryTiers, metaConfig] = await Promise.all([
    listSkills(id),
    getMemoryTierStats(id),
    getMetaSkillConfig(id),
  ])
  return NextResponse.json({ skills, memoryTiers, metaConfig })
}
