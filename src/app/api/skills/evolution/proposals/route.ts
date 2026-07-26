import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export async function GET(req: NextRequest) {
  try {
    await requireSession(req)
    const { searchParams } = new URL(req.url)
    const status = searchParams.get('status') || 'pending'
    const agentId = searchParams.get('agentId') || undefined

    const where: Record<string, unknown> = { status }
    if (agentId) where.agentId = agentId

    const proposals = await db.skillProposal.findMany({
      where: where as any,
      orderBy: { createdAt: 'desc' },
      take: 50,
    })

    return Response.json({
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
    return Response.json({ error: (e as Error).message }, { status: 500 })
  }
}
