import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string; runId: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, runId } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })

  const run = await db.evolutionRun.findFirst({
    where: { id: runId, agentId: id },
    include: {
      candidates: {
        orderBy: { createdAt: 'desc' },
        include: {
          evaluations: {
            orderBy: { createdAt: 'desc' },
            include: { evaluationCase: { select: { id: true, category: true, riskLevel: true, datasetVersion: true, input: true } } },
          },
          releases: true,
        },
      },
    },
  })
  if (!run) return NextResponse.json({ error: '未找到' }, { status: 404 })
  return NextResponse.json({ run })
}
