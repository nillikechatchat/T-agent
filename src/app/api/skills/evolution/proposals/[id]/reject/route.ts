import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { db } from '@/lib/db'
import { requireAgentWriteAccess } from '@/lib/agent-access'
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

    await db.skillProposal.update({ where: { id }, data: { status: 'rejected' } })

    return NextResponse.json({ ok: true, name: proposal.name })
  } catch (e) {
    logger.error('拒绝进化提案失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '拒绝进化提案失败' }, { status: 500 })
  }
}
