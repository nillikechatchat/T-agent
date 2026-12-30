import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { buildPersonalReview } from '@/lib/personal-review'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const days = Number(req.nextUrl.searchParams.get('days') || 7)
  const review = await buildPersonalReview(id, {
    days: Number.isFinite(days) ? days : 7,
  })
  return NextResponse.json(review)
}
