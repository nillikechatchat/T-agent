import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { chatCompletion } from '@/lib/llm'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// POST /api/group-chat — 多智能体群聊
// body: { agentIds: string[], message: string, conversationId?: string }
// 每个智能体依次回复，看到前面智能体的回复
export async function POST(req: NextRequest) {
  try {
    const { agentIds, message, conversationId } = await req.json()

    if (!agentIds || !Array.isArray(agentIds) || agentIds.length === 0) {
      return NextResponse.json({ error: '请至少选择一个智能体' }, { status: 400 })
    }
    if (!message?.trim()) {
      return NextResponse.json({ error: '消息不能为空' }, { status: 400 })
    }

    // 查询所有选中的智能体
    const agents = await db.agent.findMany({
      where: { id: { in: agentIds }, status: 'active' },
    })

    if (agents.length === 0) {
      return NextResponse.json({ error: '没有可用的智能体' }, { status: 400 })
    }

    // 构建群聊消息历史
    const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
      { role: 'system', content: '你正在参与一个多智能体群聊。多个 AI 智能体依次回复用户的问题。你可以看到前面智能体的回复，请在此基础上补充新的观点或提供不同的视角，避免重复。' },
      { role: 'user', content: message },
    ]

    const replies: Array<{
      agentId: string
      agentName: string
      agentType: string
      reply: string
      duration: number
      status: 'success' | 'failed'
    }> = []

    // 依次让每个智能体回复
    for (const agent of agents) {
      const startTime = Date.now()
      try {
        // 为每个智能体定制系统提示
        const agentMessages = [
          { role: 'system' as const, content: `${agent.systemPrompt || `你是${agent.name}。`}\n\n你正在参与多智能体群聊。请简洁回复（200字以内），补充不同视角。` },
          ...messages.filter(m => m.role !== 'system'),
        ]

        const reply = await chatCompletion(agentMessages, {
          model: agent.model || undefined,
          temperature: agent.temperature,
        })

        replies.push({
          agentId: agent.id,
          agentName: agent.name,
          agentType: agent.type,
          reply,
          duration: Date.now() - startTime,
          status: 'success',
        })

        // 将回复加入历史，供后续智能体参考
        messages.push({ role: 'assistant', content: `[${agent.name}]: ${reply}` })
      } catch (e) {
        replies.push({
          agentId: agent.id,
          agentName: agent.name,
          agentType: agent.type,
          reply: `调用失败：${(e as Error).message}`,
          duration: Date.now() - startTime,
          status: 'failed',
        })
      }
    }

    return NextResponse.json({
      replies,
      totalAgents: agents.length,
      totalDuration: replies.reduce((s, r) => s + r.duration, 0),
    })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}
