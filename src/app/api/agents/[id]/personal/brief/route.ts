import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess } from '@/lib/agent-access'
import { buildPersonalBrief } from '@/lib/personal-agent'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const windowHours = Number(req.nextUrl.searchParams.get('windowHours') || 24)
  const brief = await buildPersonalBrief(id, {
    windowHours: Number.isFinite(windowHours) ? windowHours : 24,
  })
  return NextResponse.json(brief)
}
