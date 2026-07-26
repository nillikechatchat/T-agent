import { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireSession(req)
    const { id } = await params

    const proposal = await db.skillProposal.findUnique({ where: { id } })
    if (!proposal) return Response.json({ error: '提案不存在' }, { status: 404 })
    if (proposal.status !== 'pending') return Response.json({ error: '提案已处理' }, { status: 400 })

    await db.skillProposal.update({ where: { id }, data: { status: 'rejected' } })

    return Response.json({ ok: true, name: proposal.name })
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 500 })
  }
}
