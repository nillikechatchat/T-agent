import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { requireAgentAccess } from '@/lib/agent-access'

export const dynamic = 'force-dynamic'

// 列出某智能体的所有版本快照
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) return NextResponse.json({ error: '未找到' }, { status: 404 })
  const versions = await db.agentVersion.findMany({
    where: { agentId: id },
    orderBy: { version: 'desc' },
    select: {
      id: true,
      version: true,
      name: true,
      description: true,
      model: true,
      temperature: true,
      capabilities: true,
      tags: true,
      note: true,
      createdAt: true,
    },
  })
  return NextResponse.json({ versions })
}
