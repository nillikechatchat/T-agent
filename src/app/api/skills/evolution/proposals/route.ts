import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'

export async function GET(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response
    const { searchParams } = new URL(req.url)
    const status = searchParams.get('status') || 'pending'
    const agentId = searchParams.get('agentId') || undefined

    const where: Record<string, unknown> = { status }
    if (agentId) {
      if (!await requireAgentAccess(agentId, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
      where.agentId = agentId
    } else if (session.role !== 'admin') {
      const agents = await db.agent.findMany({
        where: { OR: [{ createdBy: session.userId }, { createdBy: '' }] },
        select: { id: true },
      })
      where.agentId = { in: agents.map((agent) => agent.id) }
    }

    const proposals = await db.skillProposal.findMany({
      where: where as any,
      orderBy: { createdAt: 'desc' },
      take: 50,
    })

    return NextResponse.json({
      proposals: proposals.map((p) => ({
        id: p.id,
        agentId: p.agentId,
        name: p.name,
        description: p.description,
        content: p.content,
        category: p.category,
        changeSummary: p.changeSummary,
        validationScore: p.validationScore,
        baselineScore: p.baselineScore,
        regressionDetected: p.regressionDetected,
        status: p.status,
        createdAt: p.createdAt?.toISOString(),
      })),
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
