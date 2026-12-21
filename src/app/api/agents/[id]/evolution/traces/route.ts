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
  const feedback = new URL(req.url).searchParams.get('feedback')
  const traces = await db.executionTrace.findMany({
    where: { agentId: id, ...(feedback ? { feedback } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 50,
    select: {
      id: true, conversationId: true, userInput: true, finalReply: true, feedback: true,
      correctionText: true, category: true, redactionStatus: true, retrievalEvidence: true, createdAt: true,
    },
  })
  return NextResponse.json({ traces })
}
