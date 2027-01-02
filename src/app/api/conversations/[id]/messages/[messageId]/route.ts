import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { readJsonBody } from '@/lib/json-body'
import { enforceUsageQuota } from '@/lib/quota-response'
import { safeStreamError } from '@/lib/stream-error'
import { createNamedLogger } from '@/lib/logger'
import { MAX_CHAT_MESSAGE_LENGTH, CHAT_MESSAGE_TOO_LONG_MESSAGE } from '@/lib/chat-limits'

const logger = createNamedLogger('message-edit')

export const dynamic = 'force-dynamic'

/**
 * PATCH /api/conversations/[id]/messages/[messageId]
 * 编辑一条用户消息：更新内容并删除其后所有消息（因为后续回复已不再适用）。
 * 只允许编辑自己会话中的用户消息。
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; messageId: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id, messageId } = await params
  const parsed = await readJsonBody<{ content?: unknown }>(req)
  if (!parsed.ok) return parsed.response

  const content = typeof parsed.body.content === 'string' ? parsed.body.content.trim() : ''
  if (!content) {
    return NextResponse.json({ error: '消息内容不能为空' }, { status: 400 })
  }
  if (content.length > MAX_CHAT_MESSAGE_LENGTH) {
    return NextResponse.json({ error: CHAT_MESSAGE_TOO_LONG_MESSAGE }, { status: 400 })
  }

  const conversation = await db.conversation.findUnique({
    where: { id },
    select: { id: true, agentId: true, createdBy: true },
  })
  if (!conversation) return NextResponse.json({ error: '会话不存在' }, { status: 404 })
  if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权操作' }, { status: 403 })
  }

  const target = await db.message.findUnique({
    where: { id: messageId },
    select: { id: true, conversationId: true, role: true, createdAt: true },
  })
  if (!target) {
    return NextResponse.json({ error: '消息不存在' }, { status: 404 })
  }
  if (target.conversationId !== id) {
    return NextResponse.json({ error: '消息不属于该会话' }, { status: 400 })
  }
  if (target.role !== 'user') {
    return NextResponse.json({ error: '只能编辑用户消息' }, { status: 400 })
  }

  const quota = await enforceUsageQuota(session)
  if (!quota.ok) return quota.response

  // 原子分支：同一条消息要么完成“编辑 + 清理后续回复”，要么保持原状。
  try {
    return await db.$transaction(async (tx) => {
      const current = await tx.message.findUnique({
        where: { id: messageId },
        select: { id: true, conversationId: true, role: true },
      })
      if (!current) {
        return NextResponse.json({ error: '消息不存在' }, { status: 404 })
      }
      if (current.conversationId !== id) {
        return NextResponse.json({ error: '消息不属于该会话' }, { status: 400 })
      }
      if (current.role !== 'user') {
        return NextResponse.json({ error: '只能编辑用户消息' }, { status: 400 })
      }

      const deleted = await tx.message.deleteMany({
        where: {
          conversationId: id,
          createdAt: { gt: target.createdAt },
        },
      })
      const updated = await tx.message.update({
        where: { id: messageId },
        data: { content, tokens: Math.ceil(content.length / 3) },
        select: { id: true, content: true },
      })
      return NextResponse.json({
        ok: true,
        message: updated,
        removedAfter: deleted.count,
      })
    })
  } catch (error) {
    logger.error('编辑聊天消息失败', {
      userId: session.userId,
      conversationId: id,
      messageId,
      error: error instanceof Error ? error.message : String(error),
    })
    const safe = safeStreamError(error)
    return NextResponse.json({ error: safe.message }, { status: 502 })
  }
}
