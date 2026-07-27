import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const agentId = req.nextUrl.searchParams.get('agentId') || undefined

  try {
    const where: Record<string, unknown> = { status: 'pending' }
    if (agentId) where.agentId = agentId
    if (session.role !== 'admin') {
      const conversations = await db.conversation.findMany({
        where: { createdBy: session.userId },
        select: { id: true },
      })
      where.conversationId = { in: conversations.map((conversation) => conversation.id) }
    }

    const snapshots = await db.approvalSnapshot.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
    })

    const now = new Date()
    const expiredIds = snapshots.filter(s => s.expiresAt < now).map(s => s.id)
    if (expiredIds.length > 0) {
      await db.approvalSnapshot.updateMany({
        where: { id: { in: expiredIds } },
        data: { status: 'expired' },
      }).catch(() => {})
    }

    const active = snapshots
      .filter(s => s.status === 'pending' && s.expiresAt >= now)
      .map(s => ({
        id: s.id,
        agentId: s.agentId,
        conversationId: s.conversationId,
        pendingToolCall: parseJson(s.pendingToolCall),
        approvalLevel: s.approvalLevel,
        status: s.status,
        toolTurn: s.toolTurn,
        createdAt: s.createdAt,
        expiresAt: s.expiresAt,
      }))

    return NextResponse.json({ snapshots: active })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

function parseJson(val: unknown): unknown {
  if (typeof val === 'string') {
    try { return JSON.parse(val) } catch { return null }
  }
  return val
}
