import { db } from '@/lib/db'
import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// GET /api/workflows — 列出所有工作流（含节点/边计数）
export async function GET(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    // admin 可见所有，普通用户只能看自己的 + 系统默认的（createdBy 为空字符串）
    const where = session.role === 'admin'
      ? {}
      : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }

    const workflows = await db.workflow.findMany({
      where,
      orderBy: { updatedAt: 'desc' },
      include: {
        _count: {
          select: { nodes: true, edges: true },
        },
      },
    })

    const result = workflows.map((w) => ({
      id: w.id,
      name: w.name,
      description: w.description,
      nodeCount: w._count.nodes,
      edgeCount: w._count.edges,
      createdAt: w.createdAt,
      updatedAt: w.updatedAt,
    }))

    return NextResponse.json({ workflows: result })
  } catch (error) {
    console.error('GET /api/workflows error:', error)
    return NextResponse.json({ error: '获取工作流列表失败' }, { status: 500 })
  }
}

// POST /api/workflows — 创建工作流（含节点和边）
export async function POST(req: NextRequest) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { name, description, nodes = [], edges = [] } = body
    const agentIds: string[] = Array.from(new Set<string>(nodes.map((node: { agentId: string }) => node.agentId)))
    if (agentIds.length > 0 && session.role !== 'admin') {
      const accessibleAgents = await db.agent.count({
        where: {
          id: { in: agentIds },
          OR: [{ createdBy: session.userId }, { createdBy: '' }],
        },
      })
      if (accessibleAgents !== agentIds.length) {
        return NextResponse.json({ error: '工作流包含不可访问的智能体' }, { status: 403 })
      }
    }

    const workflow = await db.workflow.create({
      data: {
        name: name ?? '未命名工作流',
        description: description ?? '',
        createdBy: session.userId,
        nodes: {
          createMany: {
            data: nodes.map(
              (n: { id: string; agentId: string; agentName: string; agentType: string; x?: number; y?: number; config?: string }) => ({
                id: n.id,
                agentId: n.agentId,
                agentName: n.agentName,
                agentType: n.agentType,
                x: n.x ?? 0,
                y: n.y ?? 0,
                config: n.config ?? '{}',
              })
            ),
          },
        },
        edges: {
          createMany: {
            data: edges.map(
              (e: { fromNodeId: string; toNodeId: string }) => ({
                fromNodeId: e.fromNodeId,
                toNodeId: e.toNodeId,
              })
            ),
          },
        },
      },
      include: { nodes: true, edges: true },
    })

    return NextResponse.json({ workflow }, { status: 201 })
  } catch (error) {
    console.error('POST /api/workflows error:', error)
    return NextResponse.json({ error: '创建工作流失败' }, { status: 500 })
  }
}
