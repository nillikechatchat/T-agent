import { db } from '@/lib/db'

export interface PendingApprovalToolCall {
  name: string
  args: Record<string, unknown>
  callId?: string
}

export interface PendingApprovalView {
  id: string
  agentId: string
  conversationId: string
  agentName?: string
  pendingToolCall: PendingApprovalToolCall
  approvalLevel: string
  status: string
  toolTurn: number
  createdAt: Date
  expiresAt: Date
}

export interface PendingApprovalFilter {
  userId: string
  role: string
  agentId?: string
  conversationId?: string
  limit?: number
}

export interface PendingApprovalNotification {
  id: string
  type: 'alert'
  title: string
  desc: string
  time: string
  agentName?: string
  agentId: string
  severity: 'warning'
  actionView: 'chat'
  actionId: string
}

function parsePendingToolCall(raw: string): PendingApprovalToolCall {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const args = parsed.args
    return {
      name: typeof parsed.name === 'string' && parsed.name ? parsed.name : 'unknown',
      args: args && typeof args === 'object' && !Array.isArray(args)
        ? args as Record<string, unknown>
        : {},
      callId: typeof parsed.callId === 'string' ? parsed.callId : undefined,
    }
  } catch {
    return { name: 'unknown', args: {} }
  }
}

export async function listPendingHitlApprovals(
  filter: PendingApprovalFilter
): Promise<PendingApprovalView[]> {
  const now = new Date()
  const limit = Math.min(Math.max(Math.trunc(filter.limit ?? 20), 1), 50)
  const where: Record<string, unknown> = {
    status: 'pending',
    expiresAt: { gte: now },
  }
  if (filter.agentId) where.agentId = filter.agentId

  if (filter.role !== 'admin') {
    const conversations = await db.conversation.findMany({
      where: {
        createdBy: filter.userId,
        ...(filter.conversationId ? { id: filter.conversationId } : {}),
      },
      select: { id: true },
    })
    const conversationIds = conversations.map((conversation) => conversation.id)
    if (conversationIds.length === 0) return []
    where.conversationId = { in: conversationIds }
  } else if (filter.conversationId) {
    where.conversationId = filter.conversationId
  }

  const snapshots = await db.approvalSnapshot.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: limit,
  })
  if (snapshots.length === 0) return []

  const agentIds = Array.from(new Set(snapshots.map((snapshot) => snapshot.agentId)))
  const agents = await db.agent.findMany({
    where: { id: { in: agentIds } },
    select: { id: true, name: true },
  }).catch(() => [] as Array<{ id: string; name: string }>)
  const agentNames = new Map(agents.map((agent) => [agent.id, agent.name]))

  return snapshots.map((snapshot) => ({
    id: snapshot.id,
    agentId: snapshot.agentId,
    conversationId: snapshot.conversationId,
    agentName: agentNames.get(snapshot.agentId),
    pendingToolCall: parsePendingToolCall(snapshot.pendingToolCall),
    approvalLevel: snapshot.approvalLevel,
    status: snapshot.status,
    toolTurn: snapshot.toolTurn,
    createdAt: snapshot.createdAt,
    expiresAt: snapshot.expiresAt,
  }))
}

export function buildPendingApprovalNotification(
  approval: PendingApprovalView
): PendingApprovalNotification {
  const toolName = approval.pendingToolCall.name
  const level = approval.approvalLevel.toUpperCase()
  const agentPrefix = approval.agentName ? `${approval.agentName} · ` : ''
  return {
    id: `hitl-${approval.id}`,
    type: 'alert',
    title: `工具调用待审批 · ${toolName}`,
    desc: `${agentPrefix}${level} 风险 · 点击进入会话处理`,
    time: approval.createdAt.toISOString(),
    agentName: approval.agentName,
    agentId: approval.agentId,
    severity: 'warning',
    actionView: 'chat',
    actionId: approval.conversationId,
  }
}
