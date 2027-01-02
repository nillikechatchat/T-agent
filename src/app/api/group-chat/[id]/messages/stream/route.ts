import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { hermesChatStream } from '@/lib/hermes'
import { resolveModel } from '@/lib/llm'
import { getModelPricing, calculateCost } from '@/lib/models'
import { rateLimit } from '@/lib/rate-limit'
import { createNamedLogger } from '@/lib/logger'
import { createTraceContext, injectTraceHeaders, withTraceContext } from '@/lib/trace-context'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readJsonBody } from '@/lib/json-body'
import { MAX_CHAT_MESSAGE_LENGTH, CHAT_MESSAGE_TOO_LONG_MESSAGE } from '@/lib/chat-limits'
import { safeStreamError } from '@/lib/stream-error'
import {
  CONTEXT_WINDOW,
  MAX_MENTION_CHAIN,
  MAX_REPLY_AGENTS,
  FALLBACK_MODEL,
  RATE_LIMIT_CHAT_PER_MIN,
} from '@/lib/constants'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

const logger = createNamedLogger('group-chat-stream')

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
// 其他智能体的回复标为 user（标注来源），让当前智能体更自然地"看到"他人发言；
// 当前智能体自己的历史回复仍为 assistant，保留自我对话上下文。
function buildHistoryMessages(
  history: Array<{
    role: string
    content: string
    agentId: string
    agentName: string
  }>,
  currentAgentId: string
): Array<{ role: 'user' | 'assistant'; content: string }> {
  return history.map((m) => {
    if (m.role === 'user') {
      return { role: 'user' as const, content: m.content }
    }
    // 其他智能体的回复标为 user 角色（标注来源），让当前智能体更自然地看到
    if (m.agentId && m.agentId !== currentAgentId) {
      return { role: 'user' as const, content: `@${m.agentName || '其他智能体'} ${m.content}` }
    }
    // 当前智能体自己的历史回复
    return { role: 'assistant' as const, content: m.content }
  })
}

// 解析文本中 @ 提及的智能体名称，返回匹配到的 agent 列表
function parseMentions(
  text: string,
  agents: Array<{ id: string; name: string }>
): Array<{ id: string; name: string }> {
  const mentioned: Array<{ id: string; name: string }> = []
  // 按名称长度降序排列，优先匹配长名称
  const sortedAgents = [...agents].sort((a, b) => b.name.length - a.name.length)
  const matchedIds = new Set<string>()

  for (const agent of sortedAgents) {
    const escapedName = agent.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const regex = new RegExp(`@${escapedName}(?=[\\s,，。.！!？?；;:：]|$)`, 'g')
    if (regex.test(text) && !matchedIds.has(agent.id)) {
      mentioned.push({ id: agent.id, name: agent.name })
      matchedIds.add(agent.id)
    }
  }
  return mentioned
}

type SendFn = (data: unknown) => void

// 流式调用单个智能体并保存回复
// 通过 sendFn 向前端推送 thinking / token / tool_call 事件
async function callAgentAndSaveStream(
  agent: {
    id: string
    name: string
    type: string
    systemPrompt: string
    model: string
    temperature: number
  },
  groupSystemPromptExtra: string,
  contextMessages: Array<{ role: 'user' | 'assistant'; content: string }>,
  groupConversationId: string,
  allAgents: Array<{ id: string; name: string }>,
  send: SendFn,
  userId: string
): Promise<{
  reply: string
  thinking: string
  inputTokens: number
  outputTokens: number
  totalTokens: number
  mentionedAgents: Array<{ id: string; name: string }>
  failed: boolean
}> {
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

  let fullReply = ''
  let fullThinking = ''
  let inputTokens = 0
  let outputTokens = 0
  let totalTokens = 0
  let failed = false

  for await (const chunk of hermesChatStream(llmMessages, {
    temperature: agent.temperature,
    model: modelUsed,
    agentId: agent.id,
    conversationId: groupConversationId,
    userId,
    tokenScope: 'group-chat',
  })) {
    if (chunk.type === 'token' && chunk.content) {
      fullReply += chunk.content
      send({ type: 'token', content: chunk.content, agentId: agent.id })
    } else if (chunk.type === 'thinking' && chunk.content) {
      fullThinking += chunk.content
      send({ type: 'thinking', content: chunk.content, agentId: agent.id })
    } else if (chunk.type === 'tool_call') {
      // 透传工具调用事件给前端（LLM function calling 两阶段流式：开始 + 结果）
      send({
        type: 'tool_call',
        tool: chunk.tool,
        args: chunk.args,
        callId: chunk.callId,
        result: chunk.result,
        agentId: agent.id,
      })
    } else if (chunk.type === 'done') {
      inputTokens = chunk.usage?.inputTokens ?? 0
      outputTokens = chunk.usage?.outputTokens ?? 0
      totalTokens = chunk.usage?.totalTokens ?? 0
      if (chunk.workflowsExecuted) {
        for (const wf of chunk.workflowsExecuted) {
          send({
            type: 'tool_call',
            tool: 'workflow',
            agentId: agent.id,
            args: {
              workflowName: wf.workflowName,
              success: wf.success,
              steps: wf.steps.length,
              totalTokens: wf.totalTokens,
              totalDuration: wf.totalDuration,
            },
          })
        }
      }
    } else if (chunk.type === 'error') {
      failed = true
      logger.error('智能体流式调用失败', { agentId: agent.id, error: chunk.error })
      fullReply = `⚠️ ${agent.name} 调用失败：${safeStreamError(chunk.error || '模型调用失败').message}`
      send({ type: 'token', content: fullReply, agentId: agent.id })
      break
    }
  }

  const duration = Date.now() - start

  // 保存回复
  await db.groupMessage.create({
    data: {
      groupConversationId,
      role: 'assistant',
      content: fullReply,
      agentId: agent.id,
      agentName: agent.name,
      tokens: Math.ceil(fullReply.length / 3),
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
        status: failed ? 'failed' : 'success',
        tokensUsed: totalTokens || Math.ceil(fullReply.length / 3),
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

  // 解析回复中 @ 的其他智能体（失败时不触发链式）
  const mentionedAgents = failed
    ? []
    : parseMentions(fullReply, allAgents.filter((a) => a.id !== agent.id))

  return {
    reply: fullReply,
    thinking: fullThinking,
    inputTokens,
    outputTokens,
    totalTokens,
    mentionedAgents,
    failed,
  }
}

// SSE 群聊流式输出
// 事件协议：
//   { type: 'agent_start', agentId, agentName }
//   { type: 'thinking', content }
//   { type: 'token', content }
//   { type: 'agent_done', agentId, agentName, reply, tokens }
//   { type: 'tool_call', tool: 'workflow', args: {...} }
//   { type: 'done', totalAgents, successAgents }
//   { type: 'error', message }
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const limited = await rateLimit(`group-chat-stream:${session.userId}`, {
    max: RATE_LIMIT_CHAT_PER_MIN,
    windowMs: 60_000,
  })
  if (limited) return limited

  const { id } = await params
  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { content } = body ?? {}
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const traceContext = createTraceContext(req.headers.get('traceparent'))

  const stream = new ReadableStream({
    async start(controller) {
      return withTraceContext(traceContext, async () => {
        const encoder = new TextEncoder()
        let finished = false
        const send: SendFn = (data) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
        }
        const finish = (data: Record<string, unknown> = {}) => {
          if (finished) return
          finished = true
          send({ type: 'done', ...data, traceId: traceContext.traceId })
        }
        try {
        if (!content || typeof content !== 'string' || !content.trim()) {
          send({ type: 'error', message: '消息内容不能为空' })
          finish() // 补发 done 确保前端退出流式
          return
        }
        if (content.length > MAX_CHAT_MESSAGE_LENGTH) {
          send({
            type: 'error',
            message: CHAT_MESSAGE_TOO_LONG_MESSAGE,
          })
          finish()
          return
        }

        // 1. 校验群聊会话
        const conversation = await db.groupConversation.findUnique({
          where: { id },
        })
        if (!conversation) {
          send({ type: 'error', message: '群聊不存在' })
          finish() // 补发 done 确保前端退出流式
          return
        }
        if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
          send({ type: 'error', message: '群聊不存在' })
          finish()
          return
        }

        // 2. 获取会话的所有 agent
        const agentIds = parseAgentIds(conversation.agentIds)
        if (agentIds.length < 2) {
          send({ type: 'error', message: '群聊成员不足 2 个，无法继续会话' })
          finish() // 补发 done 确保前端退出流式
          return
        }
        const agents = await db.agent.findMany({
          where: { id: { in: agentIds }, status: 'active' },
        })
        if (agents.length === 0) {
          send({ type: 'error', message: '没有可用的智能体参与群聊' })
          finish() // 补发 done 确保前端退出流式
          return
        }
        const agentMap = new Map(agents.map((a) => [a.id, a]))
        const orderedAgents = agentIds
          .map((aid) => agentMap.get(aid))
          .filter((a): a is NonNullable<typeof a> => !!a)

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

        // 4. 构建共享上下文：最近 CONTEXT_WINDOW 条消息
        const totalCount = await db.groupMessage.count({ where: { groupConversationId: id } })
        const skip = Math.max(0, totalCount - CONTEXT_WINDOW)
        const recentMessages = await db.groupMessage.findMany({
          where: { groupConversationId: id },
          orderBy: [
            { createdAt: 'asc' },
            { id: 'asc' }, // 复合排序，避免毫秒同值导致顺序错乱
          ],
          skip,
          take: CONTEXT_WINDOW,
        })

        // 历史消息原始数据：在循环内按"当前被调用的 agent"重新映射角色，
        // 让每个智能体都能自然地"看到"其他人的发言（标为 user）并保留自己的回复（assistant）
        const historyRaw = recentMessages.map((m) => ({
          role: m.role,
          content: m.content,
          agentId: m.agentId,
          agentName: m.agentName,
        }))

        // 5. 解析 @ 提及，严格 @ 规则
        const userMentions = parseMentions(content, allAgentInfos)
        // 检测消息中所有 @名字 模式，找出未匹配到智能体的名字
        const mentionedNames = new Set(userMentions.map((m) => m.name))
        const allMentionMatches =
          content.match(/@([^\s@,，。.！!？?；;:：]+)/g) || []
        const allMentionNames = allMentionMatches
          .map((m) => m.slice(1))
          .filter((name) => name.length > 0)
        const unmatchedNames = [...new Set(allMentionNames)].filter(
          (name) => !mentionedNames.has(name)
        )

        if (userMentions.length === 0) {
          // 无有效 @：根据是否有未匹配名字返回精确提示
          let hintContent: string
          if (unmatchedNames.length > 0) {
            const namesStr = unmatchedNames.map((n) => `"${n}"`).join('、')
            hintContent = `未找到名为 ${namesStr} 的智能体。请检查名称拼写，或在群聊管理中将其加入群聊。`
          } else {
            // 列出群聊成员，帮助用户正确 @
            const memberNames = allAgentInfos.map((a) => `@${a.name}`).join('、')
            hintContent = `💡 群聊中请使用 **@智能体名** 指定要回复的智能体。\n\n当前群聊成员：${memberNames}\n\n没有被 @ 的智能体不会响应。`
          }
          await db.groupMessage.create({
            data: {
              groupConversationId: id,
              role: 'assistant',
              content: hintContent,
              agentId: '',
              agentName: '系统提示',
              tokens: 0,
            },
          })
          send({
            type: 'agent_start',
            agentId: '',
            agentName: '系统提示',
          })
          send({ type: 'token', content: hintContent, agentId: '' })
          send({
            type: 'agent_done',
            agentId: '',
            agentName: '系统提示',
            reply: hintContent,
            tokens: 0,
          })
          finish({ totalAgents: 0, successAgents: 0 })
          await db.groupConversation.update({
            where: { id },
            data: { updatedAt: new Date() },
          })
          return
        }

        // 6. 依次调用被 @ 的智能体，支持链式 @ 触发
        let queue: Array<{ id: string; name: string }> = userMentions
        // 本轮链式调用中已产生的回复（累积）。
        // 由于 repliedAgentIds 保证每个智能体只被调用一次，
        // 这些 in-flight 回复对后续 agent 而言都来自"其他智能体"，统一标为 user 即可。
        const inFlightMessages: Array<{ role: 'user' | 'assistant'; content: string }> = []

        const repliedAgentIds = new Set<string>()
        let chainDepth = 0
        let totalAgents = 0
        let successAgents = 0

        while (
          queue.length > 0 &&
          chainDepth < MAX_MENTION_CHAIN &&
          totalAgents < MAX_REPLY_AGENTS
        ) {
          const current = queue.shift()!
          chainDepth++

          if (repliedAgentIds.has(current.id)) continue
          const agent = agentMap.get(current.id) as any
          if (!agent) continue

          repliedAgentIds.add(current.id)
          totalAgents++

          // 通知前端：智能体开始回复
          send({ type: 'agent_start', agentId: agent.id, agentName: agent.name })

          try {
            // 为当前 agent 构建群聊共享记忆上下文（注入其自身记忆，群聊成员可见）
            let sharedMemoryContext = ''
            try {
              // 保留 db.memory.findMany：localRuntime.memory.buildContext 返回格式化字符串而非 Memory 对象，
              // 且需要 query 关键词；memory.list 按 createdAt 排序而非 importance 降序，均不兼容
              const memories = await db.memory.findMany({
                where: { agentId: agent.id },
                orderBy: { importance: 'desc' },
                take: 5,
              })
              if (memories.length > 0) {
                sharedMemoryContext = `\n\n## 共享记忆（群聊成员可见）\n${memories
                  .map((m) => `- [${m.type}] ${m.summary || m.content.slice(0, 80)}`)
                  .join('\n')}`
              }
            } catch {
              // 记忆检索失败不阻塞主流程
            }

            // 按当前 agent 重映射历史消息角色：他人回复→user，自己回复→assistant
            const historyMessages = buildHistoryMessages(historyRaw, agent.id)
            // 组装本次调用的上下文：历史 + 本轮链式已产生回复
            const contextMessages: Array<{ role: 'user' | 'assistant'; content: string }> = [
              ...historyMessages,
              ...inFlightMessages,
            ]

            const result = await callAgentAndSaveStream(
              {
                id: agent.id,
                name: agent.name,
                type: agent.type,
                systemPrompt: agent.systemPrompt,
                model: agent.model,
                temperature: agent.temperature,
              },
              sharedMemoryContext,
              contextMessages,
              id,
              allAgentInfos,
              send,
              session.userId
            )

            // 累积到本轮 in-flight 上下文：后续 agent 与当前 agent 不同，
            // 统一标为 user（标注来源），让后续智能体自然"看到"该回复
            inFlightMessages.push({
              role: 'user',
              content: `@${agent.name} ${result.reply}`,
            })

            if (!result.failed) successAgents++

            // 通知前端：单个智能体回复完成
            send({
              type: 'agent_done',
              agentId: agent.id,
              agentName: agent.name,
              reply: result.reply,
              tokens: result.totalTokens,
            })

            // 链式触发：将智能体 @ 的其他智能体加入队列
            for (const mentioned of result.mentionedAgents) {
              if (
                !repliedAgentIds.has(mentioned.id) &&
                !queue.some((q) => q.id === mentioned.id)
              ) {
                queue.push(mentioned)
              }
            }
          } catch (e) {
            logger.warn('群聊智能体流式调用失败', { agentId: agent.id, error: e instanceof Error ? e.message : String(e) })
            const errMsg = '模型调用失败，请稍后重试'
            const errContent = `⚠️ ${agent.name} 调用失败：${errMsg}`
            await db.groupMessage.create({
              data: {
                groupConversationId: id,
                role: 'assistant',
                content: errContent,
                agentId: agent.id,
                agentName: agent.name,
                tokens: 0,
              },
            })
            send({ type: 'token', content: errContent, agentId: agent.id })
            send({
              type: 'agent_done',
              agentId: agent.id,
              agentName: agent.name,
              reply: errContent,
              tokens: 0,
            })
            logger.error('智能体调用失败', { agentId: agent.id, error: errMsg })
          }
        }

        // 7. 更新会话 updatedAt
        await db.groupConversation.update({
          where: { id },
          data: { updatedAt: new Date() },
        })

        // 7.5 若有部分 @ 名字未匹配到智能体（已有部分匹配成功），追加一条系统提示
        // 不影响已匹配智能体的回复
        if (unmatchedNames.length > 0 && userMentions.length > 0) {
          const namesStr = unmatchedNames.map((n) => `"${n}"`).join('、')
          const warnContent = `⚠️ 未找到名为 ${namesStr} 的智能体，已跳过。请检查名称或将其加入群聊。`
          await db.groupMessage.create({
            data: {
              groupConversationId: id,
              role: 'assistant',
              content: warnContent,
              agentId: '',
              agentName: '系统提示',
              tokens: 0,
            },
          })
          send({ type: 'agent_start', agentId: '', agentName: '系统提示' })
          send({ type: 'token', content: warnContent, agentId: '' })
          send({
            type: 'agent_done',
            agentId: '',
            agentName: '系统提示',
            reply: warnContent,
            tokens: 0,
          })
        }

        // 8. 全部完成
        finish({ totalAgents, successAgents })
        } catch (e) {
          logger.error('群聊流式消息发送失败', { error: e instanceof Error ? e.message : String(e) })
          send({ type: 'error', message: '群聊消息发送失败，请稍后重试' })
          finish() // 补发 done 确保前端退出流式
        } finally {
          controller.close()
        }
      })
    },
  })

  return new Response(stream, {
    headers: injectTraceHeaders(traceContext, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Trace-Id': traceContext.traceId,
    }),
  })
}
