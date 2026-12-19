import { db } from '@/lib/db'
import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/workflows/[id] — 获取工作流详情（含节点和边）
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const workflow = await db.workflow.findUnique({
      where: { id },
      include: { nodes: true, edges: true },
    })

    if (!workflow) {
      return NextResponse.json({ error: '工作流不存在' }, { status: 404 })
    }

    // admin 可查任何工作流，普通用户只能查自己创建的或系统默认的（createdBy 为空字符串）
    if (session.role !== 'admin' && workflow.createdBy !== session.userId && workflow.createdBy !== '') {
      return NextResponse.json({ error: '无权查看' }, { status: 403 })
    }

    return NextResponse.json({ workflow })
  } catch (error) {
    console.error('GET /api/workflows/[id] error:', error)
    return NextResponse.json({ error: '获取工作流失败' }, { status: 500 })
  }
}

// PATCH /api/workflows/[id] — 更新工作流（名称/描述/替换节点和边）
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const body = await req.json()
    const { name, description, nodes, edges } = body

    // 检查工作流是否存在
    const existing = await db.workflow.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: '工作流不存在' }, { status: 404 })
    }

    // 校验所有权：admin 可改任何工作流，普通用户只能改自己创建的
    if (session.role !== 'admin' && existing.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权操作' }, { status: 403 })
    }

    if (nodes !== undefined && session.role !== 'admin') {
      const agentIds: string[] = Array.from(new Set<string>(nodes.map((node: { agentId: string }) => node.agentId)))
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

    // 如果包含 nodes 或 edges，需要在事务中替换
    if (nodes !== undefined || edges !== undefined) {
      const workflow = await db.$transaction(async (tx) => {
        // 先删除旧的节点和边（节点删除会级联删除边，但显式删除更安全）
        await tx.workflowEdge.deleteMany({ where: { workflowId: id } })
        await tx.workflowNode.deleteMany({ where: { workflowId: id } })

        // 重新创建节点和边
        const updated = await tx.workflow.update({
          where: { id },
          data: {
            ...(name !== undefined && { name }),
            ...(description !== undefined && { description }),
            nodes: {
              createMany: {
                data: (nodes ?? []).map(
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
                data: (edges ?? []).map(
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

        return updated
      })

      return NextResponse.json({ workflow })
    }

    // 仅更新名称/描述
    const workflow = await db.workflow.update({
      where: { id },
      data: {
        ...(name !== undefined && { name }),
        ...(description !== undefined && { description }),
      },
      include: { nodes: true, edges: true },
    })

    return NextResponse.json({ workflow })
  } catch (error) {
    console.error('PATCH /api/workflows/[id] error:', error)
    return NextResponse.json({ error: '更新工作流失败' }, { status: 500 })
  }
}

// DELETE /api/workflows/[id] — 删除工作流（级联删除节点和边）
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  // 鉴权
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params

    const existing = await db.workflow.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: '工作流不存在' }, { status: 404 })
    }

    // 校验所有权：admin 可删任何工作流，普通用户只能删自己创建的
    if (session.role !== 'admin' && existing.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权操作' }, { status: 403 })
    }

    await db.workflow.delete({ where: { id } })

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('DELETE /api/workflows/[id] error:', error)
    return NextResponse.json({ error: '删除工作流失败' }, { status: 500 })
  }
}
