import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// 可 @ 提及的资源：工作流 + 智能体（供对话 UI 的 @ 选择器使用）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const ownership = session.role === 'admin' ? {} : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }
  const [workflows, agents] = await Promise.all([
    db.workflow.findMany({
      where: ownership,
      orderBy: { updatedAt: 'desc' },
      include: { _count: { select: { nodes: true } } },
    }),
    db.agent.findMany({
      where: { status: 'active', ...ownership },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, type: true, description: true },
    }),
  ])

  return NextResponse.json({
    workflows: workflows.map((w) => ({
      id: w.id,
      name: w.name,
      description: w.description,
      nodeCount: w._count.nodes,
      type: 'workflow' as const,
    })),
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      description: a.description,
      kind: 'agent' as const,
    })),
  })
}
