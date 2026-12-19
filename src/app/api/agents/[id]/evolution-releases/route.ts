import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireAgentAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const status = new URL(req.url).searchParams.get('status')
  const releases = await db.evolutionRelease.findMany({
    where: { agentId: id, ...(status ? { status } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      candidate: {
        include: {
          run: { select: { id: true, targetCategory: true, baselineVersion: true, datasetVersion: true, model: true } },
          evaluations: {
            orderBy: { createdAt: 'desc' },
            take: 60,
            include: { evaluationCase: { select: { id: true, category: true, riskLevel: true } } },
          },
        },
      },
    },
  })
  return NextResponse.json({ releases })
}
