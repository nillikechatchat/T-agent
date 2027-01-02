import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { hermesChat } from '@/lib/hermes'
import { resolveModel } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'
import { getModelPricing, calculateCost } from '@/lib/models'
import { createNamedLogger } from '@/lib/logger'
import { CONTEXT_WINDOW, MAX_MENTION_CHAIN, MAX_REPLY_AGENTS } from '@/lib/constants'
import { rateLimit } from '@/lib/rate-limit'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readJsonBody } from '@/lib/json-body'

const MAX_BODY_BYTES = 64 * 1024

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const logger = createNamedLogger('group-chat')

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
    const prefix = m.agentName ? `@${m.agentName}` : '@助手'
    return { role: 'assistant' as const, content: `${prefix} ${m.content}` }
  })
}

// 解析文本中 @ 提及的智能体名称，返回匹配到的 agent 列表
// 支持 @名称 格式（名称含中文/英文/数字）
function parseMentions(
  text: string,
  agents: Array<{ id: string; name: string }>
): Array<{ id: string; name: string }> {
  const mentioned: Array<{ id: string; name: string }> = []
  // 按名称长度降序排列，优先匹配长名称（避免"张三"匹配到"张三丰"的子串）
  const sortedAgents = [...agents].sort((a, b) => b.name.length - a.name.length)
  const matchedIds = new Set<string>()

  for (const agent of sortedAgents) {
    // 转义正则特殊字符
    const escapedName = agent.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    // 匹配 @名称（名称后需是空格、标点或行尾，避免部分匹配）
    const regex = new RegExp(`@${escapedName}(?=[\\s,，。.！!？?；;:：]|$)`, 'g')
    if (regex.test(text) && !matchedIds.has(agent.id)) {
      mentioned.push({ id: agent.id, name: agent.name })
      matchedIds.add(agent.id)
    }
  }
  return mentioned
}

// 调用单个智能体并保存回复
async function callAgentAndSave(
  agent: { id: string; name: string; type: string; systemPrompt: string; model: string; temperature: number },
  groupSystemPromptExtra: string,
  contextMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
  groupConversationId: string,
  allAgents: Array<{ id: string; name: string }>,
  userId: string,
): Promise<{ reply: string; inputTokens: number; outputTokens: number; totalTokens: number; mentionedAgents: Array<{ id: string; name: string }> }> {
  // 群聊系统提示：共享记忆 + 严格 @ 规则
  const groupSystemPrompt = `${agent.systemPrompt || `你是${agent.name}。`}

你正在参与一个多智能体群聊。群聊中的所有消息对所有智能体共享可见。
- 你可以看到所有智能体的历史回复（标注为 @智能体名），这是群聊的共享记忆。
- **严格规则**：只有被用户或其他智能体 @ 的智能体才会回复，未被 @ 的智能体禁止响应。
- 如果你想让某个智能体回应，请在回复中使用 @智能体名 提及它（链式触发）。
- 简洁回复（200字以内），突出你的专长领域（${agent.type}）。
- 如有需要可使用 Markdown 排版。
${groupSystemPromptExtra}`

  const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: groupSystemPrompt },
    ...contextMessages,
  ]

  const start = Date.now()
  const modelUsed = await resolveModel(agent.model)
  const { reply, inputTokens, outputTokens, totalTokens } = await hermesChat(llmMessages, {
    model: modelUsed,
    temperature: agent.temperature,
    agentId: agent.id,
    userId,
    tokenScope: 'group-chat',
  })
  const duration = Date.now() - start

  // 保存回复
  await db.groupMessage.create({
    data: {
      groupConversationId,
      role: 'assistant',
      content: reply,
      agentId: agent.id,
      agentName: agent.name,
      tokens: Math.ceil(reply.length / 3),
    },
  })

  // 记录运行历史
  try {
    let cost = 0
    const pricing = await getModelPricing(modelUsed)
    if (pricing) {
      cost = calculateCost(inputTokens, outputTokens, pricing.input, pricing.output)
    }
    await db.agentRun.create({
      data: {
        agentId: agent.id,
        status: 'success',
        tokensUsed: totalTokens || Math.ceil(reply.length / 3),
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
    // 静默失败
  }

  // 解析回复中 @ 的其他智能体
  const mentionedAgents = parseMentions(reply, allAgents.filter((a) => a.id !== agent.id))

  return { reply, inputTokens, outputTokens, totalTokens, mentionedAgents }
}

// POST /api/group-chat/[id]/messages — 发送消息触发群聊
// 请求体：{ content }
// 逻辑：
//   1. 解析用户消息中的 @提及，只调用被 @ 的智能体（无 @ 则所有智能体依次回复）
//   2. 智能体回复后解析其 @提及，链式触发被 @ 的智能体（最大深度 MAX_MENTION_CHAIN）
//   3. 群聊记忆所有智能体共享（通过 contextMessages 注入完整历史）
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const limited = await rateLimit(`group-chat-message:${session.userId}`, { max: 20, windowMs: 60_000 })
  if (limited) return limited

  try {
    const { id } = await params
    const parsed = await readJsonBody(req, MAX_BODY_BYTES)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 })
    }
    const { content } = body as { content?: unknown }

    if (!content || typeof content !== 'string' || !content.trim()) {
      return NextResponse.json({ error: '消息内容不能为空' }, { status: 400 })
    }
    if (content.length > 20_000) {
      return NextResponse.json({ error: '消息内容不能超过 20000 字' }, { status: 400 })
    }

    // 1. 查询会话
    const conversation = await db.groupConversation.findUnique({
      where: { id },
    })
    if (!conversation) {
      return NextResponse.json({ error: '群聊不存在' }, { status: 404 })
    }
    if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
      return NextResponse.json({ error: '群聊不存在' }, { status: 404 })
    }
    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response

    // 2. 获取会话的所有 agent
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
    const agentMap = new Map(agents.map((a) => [a.id, a]))
    const orderedAgents = agentIds
      .map((aid) => agentMap.get(aid))
      .filter((a): a is NonNullable<typeof a> => !!a)

    // 所有智能体信息（用于 @ 解析）
    const allAgentInfos = orderedAgents.map((a: any) => ({ id: a.id, name: a.name }))

    // 3. 保存用户消息
    const userMessage = await db.groupMessage.create({
      data: {
        groupConversationId: id,
        role: 'user',
        content: content.trim(),
        tokens: Math.ceil(content.length / 3),
      },
    })

    // 4. 构建共享上下文：取最近 CONTEXT_WINDOW 条消息（含刚插入的 user 消息）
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

    // 5. 解析用户消息中的 @ 提及，确定首批回复的智能体
    // 严格 @ 规则：只有被 @ 的智能体才回复，没有被 @ 的智能体禁止响应
    const userMentions = parseMentions(content, allAgentInfos)
    if (userMentions.length === 0) {
      // 用户没有 @ 任何智能体：返回提示，不触发任何智能体回复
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
          {
            id: `hint-${Date.now()}`,
            groupConversationId: id,
            role: 'assistant',
            content: '💡 群聊中请使用 **@智能体名** 指定要回复的智能体。没有被 @ 的智能体不会响应。',
            agentId: '',
            agentName: '系统提示',
            tokens: 0,
            createdAt: new Date().toISOString(),
            status: 'success',
          },
        ],
        totalAgents: 0,
        successAgents: 0,
        userMentions: [],
      })
    }
    // 首批回复的智能体：仅被 @ 的
    const queue: Array<{ id: string; name: string }> = userMentions

    // 6. 依次调用智能体，支持链式 @ 触发
    const contextMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [
      ...historyMessages,
    ]

    const replies: Array<{
      id: string
      role: string
      content: string
      agentId: string
      agentName: string
      tokens: number
      createdAt: string
      status: 'success' | 'failed'
      error?: string
    }> = []

    const repliedAgentIds = new Set<string>() // 已回复的智能体（避免重复）
    let chainDepth = 0

    while (queue.length > 0 && chainDepth < MAX_MENTION_CHAIN && replies.length < MAX_REPLY_AGENTS) {
      const current = queue.shift()!
      chainDepth++

      // 跳过已回复的智能体
      if (repliedAgentIds.has(current.id)) continue
      const agent = agentMap.get(current.id) as any
      if (!agent) continue

      repliedAgentIds.add(current.id)

      try {
        const result = await callAgentAndSave(
          {
            id: agent.id,
            name: agent.name,
            type: agent.type,
            systemPrompt: agent.systemPrompt,
            model: agent.model,
            temperature: agent.temperature,
          },
          '', // 额外提示（可扩展）
          contextMessages,
          id,
          allAgentInfos,
          session.userId
        )

        // 追加到共享上下文
        contextMessages.push({
          role: 'assistant',
          content: `@${agent.name} ${result.reply}`,
        })

        replies.push({
          id: `reply-${agent.id}-${Date.now()}`,
          role: 'assistant',
          content: result.reply,
          agentId: agent.id,
          agentName: agent.name,
          tokens: Math.ceil(result.reply.length / 3),
          createdAt: new Date().toISOString(),
          status: 'success',
        })

        // 链式触发：将智能体 @ 的其他智能体加入队列
        for (const mentioned of result.mentionedAgents) {
          if (!repliedAgentIds.has(mentioned.id) && !queue.some((q) => q.id === mentioned.id)) {
            queue.push(mentioned)
          }
        }
      } catch (e) {
        logger.warn('群聊智能体调用失败', { agentId: agent.id, error: e instanceof Error ? e.message : String(e) })
        const errMsg = '模型调用失败，请稍后重试'
        await db.groupMessage.create({
          data: {
            groupConversationId: id,
            role: 'assistant',
            content: `⚠️ ${agent.name} 调用失败：${errMsg}`,
            agentId: agent.id,
            agentName: agent.name,
            tokens: 0,
          },
        })
        replies.push({
          id: `reply-${agent.id}-err-${Date.now()}`,
          role: 'assistant',
          content: `⚠️ ${agent.name} 调用失败：${errMsg}`,
          agentId: agent.id,
          agentName: agent.name,
          tokens: 0,
          createdAt: new Date().toISOString(),
          status: 'failed',
          error: errMsg,
        })
        logger.error('智能体调用失败', { agentId: agent.id, error: errMsg })
      }
    }

    // 7. 更新会话的 updatedAt
    await db.groupConversation.update({
      where: { id },
      data: { updatedAt: new Date() },
    })

    // 8. 返回完整消息序列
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
        ...replies,
      ],
      totalAgents: replies.length,
      successAgents: replies.filter((r) => r.status === 'success').length,
      userMentions: userMentions.map((m) => m.name),
    })
  } catch (e) {
    logger.error('群聊消息发送失败', { error: (e as Error).message })
    return NextResponse.json({ error: '群聊消息发送失败' }, { status: 500 })
  }
}
