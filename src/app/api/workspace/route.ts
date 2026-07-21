import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { getWorkspaceInfo } from '@/lib/workspace'

export const dynamic = 'force-dynamic'

// GET /api/workspace — 列出所有智能体及其工作空间信息
// 返回 { agents: [{ id, name, type, description, workspace: WorkspaceInfo }] }
export async function GET(req: NextRequest) {
  // 鉴权：必须登录
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    // 查询全部智能体（按创建时间升序，与 /api/agents 保持一致）
    const agents = await db.agent.findMany({
      ...(session.role === 'admin' ? {} : { where: { createdBy: session.userId } }),
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        name: true,
        type: true,
        description: true,
      },
    })

    // 并发获取每个智能体的 workspace 信息
    const enriched = await Promise.all(
      agents.map(async (agent) => {
        const workspace = await getWorkspaceInfo(agent.id)
        return { ...agent, workspace }
      }),
    )

    return NextResponse.json({ agents: enriched })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
