import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { submitReviewFeedback } from '@/lib/personal-review'
import { requireSession } from '@/lib/session-guard'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const feedback = await db.personalReviewFeedback.findMany({
    where: { agentId: id },
    orderBy: { createdAt: 'desc' },
    take: 10,
  })
  return NextResponse.json({ feedback })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody<{
    reviewDateKey?: unknown
    helpfull?: unknown
    note?: unknown
  }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const reviewDateKey = typeof body?.reviewDateKey === 'string' ? body.reviewDateKey : ''
  if (!/^\d{4}-\d{2}-\d{2}$/.test(reviewDateKey.trim().slice(0, 10))) {
    return NextResponse.json({ error: 'reviewDateKey 格式应为 YYYY-MM-DD' }, { status: 400 })
  }
  if (typeof body?.helpfull !== 'boolean') {
    return NextResponse.json({ error: 'helpfull 必须为布尔值' }, { status: 400 })
  }
  const note = typeof body?.note === 'string' ? body.note.slice(0, 1000) : ''
  const feedback = await submitReviewFeedback(id, reviewDateKey, body.helpfull, note)
  return NextResponse.json({ feedback })
}
