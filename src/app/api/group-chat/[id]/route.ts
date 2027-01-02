import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'

// 安全解析 agentIds JSON 字符串
function parseAgentIds(raw: string): string[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      return parsed.filter((x) => typeof x === 'string' && x.length > 0)
    }
  } catch {
    // ignore parse error
  }
  return []
}

// GET /api/group-chat/[id] — 获取群聊会话详情 + 消息历史
// 返回 { conversation: {...}, messages: [...] }，消息按 createdAt 升序
async function serializeConversationDetail(conv: {
  id: string
  title: string
  description: string
  agentIds: string
  createdBy: string
  matrixRoomId: string
  createdAt: Date
  updatedAt: Date
}) {
  const agentIds = parseAgentIds(conv.agentIds)
  const agents = agentIds.length > 0
    ? await db.agent.findMany({
        where: { id: { in: agentIds } },
        select: { id: true, name: true, type: true, avatar: true, status: true, model: true, temperature: true, systemPrompt: true },
      })
    : []
  const agentMap = new Map(agents.map((a) => [a.id, a]))
  const orderedAgents = agentIds
    .map((id) => agentMap.get(id))
    .filter((a): a is NonNullable<typeof a> => !!a)

  return {
    id: conv.id,
    title: conv.title,
    description: conv.description,
    agentIds,
    agents: orderedAgents,
    createdBy: conv.createdBy,
    matrixRoomId: conv.matrixRoomId,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
  }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params

    const conversation = await db.groupConversation.findUnique({
      where: { id },
    })
    if (!conversation) {
      return NextResponse.json({ error: '群聊不存在' }, { status: 404 })
    }

    // 校验所有权：admin 可查任何群聊，普通用户只能查自己创建的
    if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权查看' }, { status: 403 })
    }

    const messages = await db.groupMessage.findMany({
      where: { groupConversationId: id },
      orderBy: [
        { createdAt: 'asc' },
        { id: 'asc' }, // 复合排序，避免毫秒同值导致顺序错乱
      ],
    })

    const serializedConv = await serializeConversationDetail(conversation)

    return NextResponse.json({
      conversation: serializedConv,
      messages: messages.map((m) => ({
        id: m.id,
        groupConversationId: m.groupConversationId,
        role: m.role,
        content: m.content,
        agentId: m.agentId,
        agentName: m.agentName,
        tokens: m.tokens,
        createdAt: m.createdAt,
      })),
    })
  } catch (e) {
    console.error('GET /api/group-chat/[id] error:', e)
    return NextResponse.json({ error: '获取群聊详情失败' }, { status: 500 })
  }
}

// PATCH /api/group-chat/[id] — 更新群聊会话
// 请求体：{ title?, description?, agentIds? }，用于成员管理（添加/移除 agent）
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const parsed = await readJsonBody(req, MAX_BODY_BYTES)
    if (!parsed.ok) return parsed.response
    const { title, description, agentIds } = parsed.body

    const existing = await db.groupConversation.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: '群聊不存在' }, { status: 404 })
    }

    // 校验所有权：admin 可改任何群聊，普通用户只能改自己创建的
    if (session.role !== 'admin' && existing.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权操作' }, { status: 403 })
    }

    // 准备更新数据
    const updateData: Record<string, unknown> = {}
    if (title !== undefined) {
      const t = String(title).trim()
      if (!t) {
        return NextResponse.json({ error: '群聊标题不能为空' }, { status: 400 })
      }
      updateData.title = t
    }
    if (description !== undefined) {
      updateData.description = String(description)
    }
    if (agentIds !== undefined) {
      // 校验 agentIds
      if (!Array.isArray(agentIds) || agentIds.length < 2) {
        return NextResponse.json(
          { error: '群聊至少需要 2 个智能体' },
          { status: 400 }
        )
      }
      const uniqueAgentIds = Array.from(new Set(agentIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)))
      if (uniqueAgentIds.length < 2) {
        return NextResponse.json(
          { error: '群聊至少需要 2 个不重复的智能体' },
          { status: 400 }
        )
      }
      const agents = await db.agent.findMany({
        where: { id: { in: uniqueAgentIds }, status: 'active' },
        select: { id: true, createdBy: true },
      })
      if (agents.length < 2) {
        return NextResponse.json(
          { error: '可用智能体不足 2 个，请检查智能体状态' },
          { status: 400 }
        )
      }
      const allowedAgents = session.role === 'admin'
        ? agents
        : agents.filter((agent) => agent.createdBy === session.userId || agent.createdBy === '')
      if (allowedAgents.length < 2) {
        return NextResponse.json(
          { error: '无权使用所选智能体，或可用智能体不足 2 个' },
          { status: 403 }
        )
      }
      const agentSet = new Set(allowedAgents.map((a) => a.id))
      const orderedIds = uniqueAgentIds.filter((aid) => agentSet.has(aid))
      updateData.agentIds = JSON.stringify(orderedIds)
    }

    const updated = await db.groupConversation.update({
      where: { id },
      data: updateData,
    })

    const serialized = await serializeConversationDetail(updated)

    return NextResponse.json({ conversation: serialized })
  } catch (e) {
    console.error('PATCH /api/group-chat/[id] error:', e)
    return NextResponse.json({ error: '更新群聊失败' }, { status: 500 })
  }
}

// DELETE /api/group-chat/[id] — 删除群聊会话
// 级联删除消息（通过 schema onDelete: Cascade）
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params

    const existing = await db.groupConversation.findUnique({ where: { id } })
    if (!existing) {
      return NextResponse.json({ error: '群聊不存在' }, { status: 404 })
    }

    // 校验所有权：admin 可删任何群聊，普通用户只能删自己创建的
    if (session.role !== 'admin' && existing.createdBy !== session.userId) {
      return NextResponse.json({ error: '无权操作' }, { status: 403 })
    }

    await db.groupConversation.delete({ where: { id } })

    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('DELETE /api/group-chat/[id] error:', e)
    return NextResponse.json({ error: '删除群聊失败' }, { status: 500 })
  }
}
