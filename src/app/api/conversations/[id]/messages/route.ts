import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { chatCompletion } from '@/lib/llm'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const messages = await db.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: 'asc' },
  })
  return NextResponse.json({ messages })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const body = await req.json()
  const { content } = body
  if (!content) return NextResponse.json({ error: 'content 必填' }, { status: 400 })

  const conversation = await db.conversation.findUnique({
    where: { id },
    include: { agent: true },
  })
  if (!conversation) return NextResponse.json({ error: '会话不存在' }, { status: 404 })

  // Save user message
  const userMsg = await db.message.create({
    data: { conversationId: id, role: 'user', content, tokens: Math.ceil(content.length / 3) },
  })

  // Build message history for LLM
  const history = await db.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: 'asc' },
    take: 20,
  })

  // 主管智能体记忆增强：为 supervisor 类型注入跨会话记忆上下文
  let memoryContext = ''
  if (conversation.agent.type === 'supervisor') {
    // 查找该智能体近 7 天的其他会话历史（作为长期记忆）
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
    const otherConvs = await db.conversation.findMany({
      where: {
        agentId: conversation.agentId,
        id: { not: id },
        updatedAt: { gte: weekAgo },
      },
      orderBy: { updatedAt: 'desc' },
      take: 3,
      select: { id: true, title: true },
    })
    const memories: string[] = []
    for (const oc of otherConvs) {
      const msgs = await db.message.findMany({
        where: { conversationId: oc.id, role: 'user' },
        orderBy: { createdAt: 'asc' },
        take: 3,
        select: { content: true },
      })
      if (msgs.length > 0) {
        memories.push(`【${oc.title}】${msgs.map((m) => m.content.slice(0, 100)).join(' | ')}`)
      }
    }
    if (memories.length > 0) {
      memoryContext = `\n\n## 跨会话记忆（近 7 天用户偏好与历史）\n${memories.join('\n')}\n\n请在回复中适当引用这些记忆，保持对话连贯性。`
    }
  }

  const systemPrompt = conversation.agent.systemPrompt + memoryContext

  const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt },
    ...history.map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    })),
  ]

  const start = Date.now()
  let reply = ''
  let failed = false
  try {
    reply = await chatCompletion(llmMessages, {
      temperature: conversation.agent.temperature,
      model: conversation.agent.model || 'glm-4.6',
    })
  } catch (e) {
    failed = true
    reply = `抱歉，调用模型时出错：${(e as Error).message}`
  }
  const duration = Date.now() - start

  const assistantMsg = await db.message.create({
    data: {
      conversationId: id,
      role: 'assistant',
      content: reply,
      tokens: Math.ceil(reply.length / 3),
    },
  })

  // Record run
  await db.agentRun.create({
    data: {
      agentId: conversation.agentId,
      status: failed ? 'failed' : 'success',
      tokensUsed: userMsg.tokens + assistantMsg.tokens,
      duration,
      model: conversation.agent.model || 'glm-4.6',
    },
  })

  await db.agent.update({
    where: { id: conversation.agentId },
    data: { totalRuns: { increment: 1 } },
  })

  await db.conversation.update({ where: { id }, data: { updatedAt: new Date() } })

  return NextResponse.json({ userMessage: userMsg, assistantMessage: assistantMsg })
}
