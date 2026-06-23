import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { hermesChat } from '@/lib/hermes'
import { requireSession } from '@/lib/session-guard'
import { getModelPricing, calculateCost } from '@/lib/models'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// 上下文窗口：最近 N 条消息注入 LLM
const CONTEXT_WINDOW = 20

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

// 把历史 GroupMessage 转换为 LLM 消息数组（user / assistant 角色映射）
function buildHistoryMessages(
  history: Array<{
    role: string
    content: string
    agentId: string
    agentName: string
  }>
): Array<{ role: 'user' | 'assistant'; content: string }> {
  return history.map((m) => {
    if (m.role === 'user') {
      return { role: 'user' as const, content: m.content }
    }
    // assistant：标注归属 agent，方便其他 agent 区分
    const prefix = m.agentName ? `[${m.agentName}]` : '[助手]'
    return { role: 'assistant' as const, content: `${prefix} ${m.content}` }
  })
}

// POST /api/group-chat/[id]/messages — 发送消息触发群聊
// 请求体：{ content }
// 逻辑：保存用户消息 → 依次调用每个 agent 的 hermesChat → 每个 agent 看到前面 agent 的回复 → 持久化每条回复
// 返回 { messages: [用户消息, agent1回复, agent2回复, ...] }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  try {
    const { id } = await params
    const body = await req.json()
    const { content } = body ?? {}

    if (!content || typeof content !== 'string' || !content.trim()) {
      return NextResponse.json({ error: '消息内容不能为空' }, { status: 400 })
    }

    // 1. 查询会话
    const conversation = await db.groupConversation.findUnique({
      where: { id },
    })
    if (!conversation) {
      return NextResponse.json({ error: '群聊不存在' }, { status: 404 })
    }

    // 2. 获取会话的所有 agent（按 agentIds 顺序，确保稳定）
    const agentIds = parseAgentIds(conversation.agentIds)
    if (agentIds.length < 2) {
      return NextResponse.json(
        { error: '群聊成员不足 2 个，无法继续会话' },
        { status: 400 }
      )
    }
    const agents = await db.agent.findMany({
      where: { id: { in: agentIds }, status: 'active' },
    })
    if (agents.length === 0) {
      return NextResponse.json(
        { error: '没有可用的智能体参与群聊' },
        { status: 400 }
      )
    }
    // 按 agentIds 顺序排列
    const agentMap = new Map(agents.map((a) => [a.id, a]))
    const orderedAgents = agentIds
      .map((aid) => agentMap.get(aid))
      .filter((a): a is NonNullable<typeof a> => !!a)

    // 3. 保存用户消息
    const userMessage = await db.groupMessage.create({
      data: {
        groupConversationId: id,
        role: 'user',
        content: content.trim(),
        tokens: Math.ceil(content.length / 3),
      },
    })

    // 4. 构建上下文：取最近 CONTEXT_WINDOW 条消息（包含刚插入的 user 消息）
    const totalCount = await db.groupMessage.count({ where: { groupConversationId: id } })
    const skip = Math.max(0, totalCount - CONTEXT_WINDOW)
    const recentMessages = await db.groupMessage.findMany({
      where: { groupConversationId: id },
      orderBy: { createdAt: 'asc' },
      skip,
      take: CONTEXT_WINDOW,
    })

    const historyMessages = buildHistoryMessages(
      recentMessages.map((m) => ({
        role: m.role,
        content: m.content,
        agentId: m.agentId,
        agentName: m.agentName,
      }))
    )

    // 5. 依次调用每个 agent 的 hermesChat
    // 每个 agent 看到前面 agent 的回复（通过 contextMessages 不断追加）
    const contextMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [
      ...historyMessages,
    ]

    const replies: Array<{
      id: string
      groupConversationId: string
      role: string
      content: string
      agentId: string
      agentName: string
      tokens: number
      createdAt: Date
      status: 'success' | 'failed'
      error?: string
    }> = []

    for (const agent of orderedAgents) {
      try {
        // 为每个 agent 定制系统提示：群聊上下文 + agent 自身 prompt
        const groupSystemPrompt = `${agent.systemPrompt || `你是${agent.name}。`}

你正在参与一个多智能体群聊。多个 AI 智能体将依次回复用户的问题。
- 你可以看到前面智能体的回复（标注为 [智能体名]），请在此基础上补充新的观点或提供不同的视角，避免简单重复。
- 简洁回复（200字以内），突出你的专长领域（${agent.type}）。
- 如有需要可使用 Markdown 排版。`

        const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
          { role: 'system', content: groupSystemPrompt },
          ...contextMessages,
        ]

        const start = Date.now()
        const modelUsed = agent.model || 'glm-4.6'
        // 走 Hermes 运行时：享受记忆 + 工作流工具 + 智能体调度
        const { reply, inputTokens, outputTokens, totalTokens } = await hermesChat(llmMessages, {
          model: modelUsed,
          temperature: agent.temperature,
          agentId: agent.id,
          // 群聊暂时不传 conversationId，避免记忆系统按单聊会话处理
        })
        const duration = Date.now() - start

        const tokens = totalTokens || Math.ceil(reply.length / 3)
        // 6. 每个 agent 的回复保存为 GroupMessage（role=assistant, agentId=xxx）
        const assistantMsg = await db.groupMessage.create({
          data: {
            groupConversationId: id,
            role: 'assistant',
            content: reply,
            agentId: agent.id,
            agentName: agent.name,
            tokens: Math.ceil(reply.length / 3),
          },
        })

        // 追加到 context，供下一个 agent 参考
        contextMessages.push({
          role: 'assistant',
          content: `[${agent.name}] ${reply}`,
        })

        replies.push({
          id: assistantMsg.id,
          groupConversationId: assistantMsg.groupConversationId,
          role: assistantMsg.role,
          content: assistantMsg.content,
          agentId: assistantMsg.agentId,
          agentName: assistantMsg.agentName,
          tokens: assistantMsg.tokens,
          createdAt: assistantMsg.createdAt,
          status: 'success',
        })

        // 计算成本（元）：使用 getModelPricing 获取价格（DB 优先）
        let cost = 0
        try {
          const pricing = await getModelPricing(modelUsed)
          if (pricing) {
            cost = calculateCost(inputTokens, outputTokens, pricing.input, pricing.output)
          }
        } catch {
          // 静默失败
        }

        // 记录 agent 运行历史（含 token 明细与成本）
        try {
          await db.agentRun.create({
            data: {
              agentId: agent.id,
              status: 'success',
              tokensUsed: tokens,
              inputTokens,
              outputTokens,
              duration,
              model: modelUsed,
              cost,
            },
          })
          await db.agent.update({
            where: { id: agent.id },
            data: { totalRuns: { increment: 1 } },
          })
        } catch {
          // 静默失败：运行记录写入失败不影响主流程
        }
      } catch (e) {
        const errMsg = (e as Error).message || '调用失败'
        // 失败时也保存一条系统消息，便于用户看到错误信息
        const failedMsg = await db.groupMessage.create({
          data: {
            groupConversationId: id,
            role: 'assistant',
            content: `⚠️ ${agent.name} 调用失败：${errMsg}`,
            agentId: agent.id,
            agentName: agent.name,
            tokens: 0,
          },
        })

        contextMessages.push({
          role: 'assistant',
          content: `[${agent.name}] 调用失败：${errMsg}`,
        })

        replies.push({
          id: failedMsg.id,
          groupConversationId: failedMsg.groupConversationId,
          role: failedMsg.role,
          content: failedMsg.content,
          agentId: failedMsg.agentId,
          agentName: failedMsg.agentName,
          tokens: failedMsg.tokens,
          createdAt: failedMsg.createdAt,
          status: 'failed',
          error: errMsg,
        })
      }
    }

    // 7. 更新会话的 updatedAt
    await db.groupConversation.update({
      where: { id },
      data: { updatedAt: new Date() },
    })

    // 8. 返回完整消息序列：[用户消息, agent1回复, agent2回复, ...]
    return NextResponse.json({
      messages: [
        {
          id: userMessage.id,
          groupConversationId: userMessage.groupConversationId,
          role: userMessage.role,
          content: userMessage.content,
          agentId: userMessage.agentId,
          agentName: userMessage.agentName,
          tokens: userMessage.tokens,
          createdAt: userMessage.createdAt,
        },
        ...replies.map((r) => ({
          id: r.id,
          groupConversationId: r.groupConversationId,
          role: r.role,
          content: r.content,
          agentId: r.agentId,
          agentName: r.agentName,
          tokens: r.tokens,
          createdAt: r.createdAt,
          status: r.status,
          error: r.error,
        })),
      ],
      totalAgents: orderedAgents.length,
      successAgents: replies.filter((r) => r.status === 'success').length,
    })
  } catch (e) {
    console.error('POST /api/group-chat/[id]/messages error:', e)
    return NextResponse.json({ error: '群聊消息发送失败' }, { status: 500 })
  }
}
