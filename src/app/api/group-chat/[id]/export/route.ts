import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import {
  makeConversationFilename,
  renderGroupConversationMarkdown,
} from '@/lib/chat-export'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const conversation = await db.groupConversation.findUnique({
    where: { id },
    include: {
      messages: {
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          role: true,
          content: true,
          agentId: true,
          agentName: true,
          createdAt: true,
        },
      },
    },
  })
  if (!conversation) return NextResponse.json({ error: '群聊不存在' }, { status: 404 })
  if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权查看' }, { status: 403 })
  }

  const markdown = renderGroupConversationMarkdown(
    {
      id: conversation.id,
      title: conversation.title,
      createdAt: conversation.createdAt.toISOString(),
      updatedAt: conversation.updatedAt.toISOString(),
    },
    conversation.description,
    conversation.messages.map((message) => ({
      id: message.id,
      role: message.role,
      content: message.content,
      agentId: message.agentId,
      agentName: message.agentName,
      createdAt: message.createdAt.toISOString(),
    }))
  )

  return new NextResponse(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(makeConversationFilename(conversation.title))}`,
      'Cache-Control': 'no-store',
    },
  })
}
