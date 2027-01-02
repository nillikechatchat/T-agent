import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// 安全解析 agentIds JSON 字符串为字符串数组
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

// 把 GroupConversation 记录序列化为前端可用的对象（含 agentIds 数组 + 最新一条消息预览）
async function serializeConversation(conv: {
  id: string
  title: string
  description: string
  agentIds: string
  createdBy: string
  matrixRoomId: string
  createdAt: Date
  updatedAt: Date
  _count?: { messages: number }
}) {
  const agentIds = parseAgentIds(conv.agentIds)
  // 查询参与的 agent 信息（用于列表展示头像/名称）
  const agents = agentIds.length > 0
    ? await db.agent.findMany({
        where: { id: { in: agentIds } },
        select: { id: true, name: true, type: true, avatar: true, status: true },
      })
    : []
  // 按 agentIds 的顺序排列，确保稳定展示
  const agentMap = new Map(agents.map((a) => [a.id, a]))
  const orderedAgents = agentIds
    .map((id) => agentMap.get(id))
    .filter((a): a is NonNullable<typeof a> => !!a)

  // 最新一条消息预览
  const lastMessage = await db.groupMessage.findFirst({
    where: { groupConversationId: conv.id },
    orderBy: { createdAt: 'desc' },
    select: { id: true, role: true, content: true, agentId: true, agentName: true, createdAt: true },
  })

  return {
    id: conv.id,
    title: conv.title,
    description: conv.description,
    agentIds,
    agents: orderedAgents,
    createdBy: conv.createdBy,
    matrixRoomId: conv.matrixRoomId,
    messageCount: conv._count?.messages ?? 0,
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    lastMessage: lastMessage
      ? {
          id: lastMessage.id,
          role: lastMessage.role,
          content: lastMessage.content.slice(0, 200),
          agentId: lastMessage.agentId,
          agentName: lastMessage.agentName,
          createdAt: lastMessage.createdAt,
        }
      : null,
  }
}

// GET /api/group-chat — 列出所有群聊会话
// 返回 { conversations: [...] }，含最新一条消息预览，按 updatedAt 倒序
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const conversations = await db.groupConversation.findMany({
      where: session.role === 'admin' ? {} : { createdBy: session.userId },
      orderBy: { updatedAt: 'desc' },
      include: { _count: { select: { messages: true } } },
      take: 100,
    })

    const result = await Promise.all(conversations.map(serializeConversation))

    return NextResponse.json({ conversations: result })
  } catch (e) {
    console.error('GET /api/group-chat error:', e)
    return NextResponse.json({ error: '获取群聊列表失败' }, { status: 500 })
  }
}

// POST /api/group-chat — 创建群聊会话
// 请求体：{ title?, agentIds: string[], description? }
// agentIds 至少 2 个，返回 { conversation: {...} }
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { title, agentIds, description } = body ?? {}

    // 校验 agentIds
    if (!Array.isArray(agentIds) || agentIds.length < 2) {
      return NextResponse.json(
        { error: '群聊至少需要 2 个智能体' },
        { status: 400 }
      )
    }
    const uniqueAgentIds = Array.from(new Set(agentIds.filter((x: unknown): x is string => typeof x === 'string' && x.length > 0)))
    if (uniqueAgentIds.length < 2 || uniqueAgentIds.length > 20 ||
      (typeof title === 'string' && title.length > 200) ||
      (typeof description === 'string' && description.length > 1000)) {
      return NextResponse.json(
        { error: '群聊参数不合法' },
        { status: 400 }
      )
    }

    // 校验智能体是否存在且为 active
    const agents = await db.agent.findMany({
      where: { id: { in: uniqueAgentIds }, status: 'active' },
        select: { id: true, name: true, createdBy: true },
    })
    if (agents.length < 2) {
      return NextResponse.json(
        { error: '可用智能体不足 2 个，请检查智能体状态' },
        { status: 400 }
      )
    }
    const accessibleAgents = session.role === 'admin'
      ? agents
      : agents.filter((agent) => agent.createdBy === session.userId || agent.createdBy === '')
    if (accessibleAgents.length < 2) {
      return NextResponse.json(
        { error: '无权使用所选智能体，或可用智能体不足 2 个' },
        { status: 403 }
      )
    }
    // 按 uniqueAgentIds 顺序排列
    const agentMap = new Map(accessibleAgents.map((a) => [a.id, a]))
    const orderedIds = uniqueAgentIds.filter((id) => agentMap.has(id))

    // 默认标题：用智能体名称拼接
    const orderedAgentNames = orderedIds.map((id) => (agentMap.get(id) as any).name)
    const fallbackTitle = orderedAgentNames.length > 3
      ? `${orderedAgentNames.slice(0, 3).join('、')} 等 ${orderedAgentNames.length} 人群聊`
      : orderedAgentNames.join('、') + ' 群聊'

    const conversation = await db.groupConversation.create({
      data: {
        title: (title && String(title).trim()) || fallbackTitle,
        description: description ? String(description) : '',
        agentIds: JSON.stringify(orderedIds),
        createdBy: session.userId,
      },
      include: { _count: { select: { messages: true } } },
    })

    const serialized = await serializeConversation(conversation)

    return NextResponse.json({ conversation: serialized }, { status: 201 })
  } catch (e) {
    console.error('POST /api/group-chat error:', e)
    return NextResponse.json({ error: '创建群聊失败' }, { status: 500 })
  }
}
