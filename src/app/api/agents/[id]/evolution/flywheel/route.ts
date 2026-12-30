import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { requireSession } from '@/lib/session-guard'
import { advanceEvolutionFlywheel, getFlywheelDecision } from '@/lib/evolution/flywheel'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  return NextResponse.json(await getFlywheelDecision(id))
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体进化飞轮' }, { status: 403 })
  }
  return NextResponse.json(await advanceEvolutionFlywheel(id, session.userId))
}
