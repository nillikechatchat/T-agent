import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { rebalanceMemories } from '@/lib/harness-evolution/memory-manager'
import { getMetaSkillConfig } from '@/lib/harness-evolution/meta-skill'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const config = await getMetaSkillConfig(id)
  const result = await rebalanceMemories(id, {
    promotionThreshold: config.memoryPromotionThreshold,
    demotionDays: config.memoryDemotionDays,
    forgetDays: config.memoryForgetDays,
  })
  return NextResponse.json(result)
}
