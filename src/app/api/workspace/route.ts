import { NextRequest, NextResponse } from 'next/server'
import { logger } from '@/lib/logger'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { getWorkspaceInfo, clearWorkspace } from '@/lib/workspace'
import { requireAgentAccess } from '@/lib/agent-access'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  try {
    const agents = await db.agent.findMany({
      where: session.role === 'admin'
        ? {}
        : { OR: [{ createdBy: session.userId }, { createdBy: '' }] },
      select: { id: true, name: true, description: true, createdAt: true },
      orderBy: { createdAt: 'asc' },
    })
    const result = await Promise.all(
      agents.map(async (a) => {
        const info = await getWorkspaceInfo(a.id)
        return { ...a, workspace: info }
      })
    )
    return NextResponse.json({ agents: result })
  } catch (e) {
    logger.error('工作空间操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工作空间操作失败' }, { status: 500 })
  }
}

export async function DELETE(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  try {
    const { searchParams } = new URL(req.url)
    const agentId = searchParams.get('agentId')
    if (!agentId) return NextResponse.json({ error: 'agentId 必填' }, { status: 400 })
    if (!await requireAgentAccess(agentId, session)) {
      return NextResponse.json({ error: '无权操作该工作区' }, { status: 403 })
    }
    await clearWorkspace(agentId)
    return NextResponse.json({ ok: true, agentId })
  } catch (e) {
    logger.error('工作空间操作失败', { error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工作空间操作失败' }, { status: 500 })
  }
}
