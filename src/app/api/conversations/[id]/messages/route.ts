import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { hermesChat } from '@/lib/hermes'
import { resolveModel } from '@/lib/llm'
import { getModelPricing, calculateCost } from '@/lib/models'
import { requireSession } from '@/lib/session-guard'
import { isAuthorizationAllowedForRole, parseChatExecutionPolicy } from '@/lib/chat-execution-policy'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readJsonBody } from '@/lib/json-body'
import { MAX_CHAT_MESSAGE_LENGTH, CHAT_MESSAGE_TOO_LONG_MESSAGE } from '@/lib/chat-limits'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(_req)
  if (!session.ok) return session.response

  const { id } = await params
  const conversation = await db.conversation.findUnique({ where: { id } })
  if (!conversation) return NextResponse.json({ error: '会话不存在' }, { status: 404 })
  if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权查看' }, { status: 403 })
  }

  const messages = await db.message.findMany({
    where: { conversationId: id },
    orderBy: { createdAt: 'asc' },
  })
  return NextResponse.json({ messages })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const content = typeof body.content === 'string' ? body.content.trim() : ''
  if (!content) return NextResponse.json({ error: 'content 必填' }, { status: 400 })
  if (content.length > MAX_CHAT_MESSAGE_LENGTH) {
    return NextResponse.json({ error: CHAT_MESSAGE_TOO_LONG_MESSAGE }, { status: 400 })
  }
  const parsedPolicy = parseChatExecutionPolicy(body?.executionPolicy)
  if (!parsedPolicy.ok) {
    return NextResponse.json({ error: parsedPolicy.error }, { status: 400 })
  }
  if (!isAuthorizationAllowedForRole(parsedPolicy.policy.authorization, session.role)) {
    return NextResponse.json(
      { error: '当前账号无权使用该授权级别（全部放权仅管理员可用）' },
      { status: 403 }
    )
  }
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response

  const conversation = await db.conversation.findUnique({
    where: { id },
    include: { agent: true },
  })
  if (!conversation) return NextResponse.json({ error: '会话不存在' }, { status: 404 })
  if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
    return NextResponse.json({ error: '无权发送消息' }, { status: 403 })
  }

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

  // 构建 LLM 消息（使用 agent 的 systemPrompt 作为基础，Hermes 运行时会在其上叠加记忆+工作流）
  const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: conversation.agent.systemPrompt },
    ...history.map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    })),
  ]

  const start = Date.now()
  const modelUsed = await resolveModel(conversation.agent.model)
  // 经由 Hermes 运行时调用（底座：记忆 + 工作流工具 + 智能体调度）
  const { reply, workflowsExecuted, inputTokens, outputTokens, totalTokens } = await hermesChat(llmMessages, {
    temperature: conversation.agent.temperature,
    model: modelUsed,
    agentId: conversation.agentId,
    conversationId: id,
    userId: session.userId,
    executionPolicy: parsedPolicy.policy,
  })
  const duration = Date.now() - start
  const failed = reply.startsWith('抱歉，调用模型时出错')

  const assistantMsg = await db.message.create({
    data: {
      conversationId: id,
      role: 'assistant',
      content: reply,
      tokens: Math.ceil(reply.length / 3),
    },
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

  // Record run（含 token 明细与成本）
  await db.agentRun.create({
    data: {
      agentId: conversation.agentId,
      status: failed ? 'failed' : 'success',
      tokensUsed: totalTokens || (userMsg.tokens + assistantMsg.tokens),
      inputTokens,
      outputTokens,
      duration,
      model: modelUsed,
      cost,
    },
  })

  await db.agent.update({
    where: { id: conversation.agentId },
    data: { totalRuns: { increment: 1 } },
  })

  await db.conversation.update({ where: { id }, data: { updatedAt: new Date() } })

  return NextResponse.json({
    userMessage: userMsg,
    assistantMessage: assistantMsg,
    workflowsExecuted: workflowsExecuted.length > 0 ? workflowsExecuted.map((w) => ({
      workflowName: w.workflowName,
      success: w.success,
      steps: w.steps.length,
      totalTokens: w.totalTokens,
      totalDuration: w.totalDuration,
    })) : undefined,
  })
}
