import { NextRequest } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { hermesChat } from '@/lib/hermes'
import { getModelPricing, calculateCost } from '@/lib/models'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// SSE 流式输出 LLM 回复
// body: { content: string }（用户消息）
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  const { id } = await params
  const body = await req.json()

  const stream = new ReadableStream({
    async start(controller) {
      const encoder = new TextEncoder()
      const send = (data: unknown) => {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
      }
      try {
        const { content } = body
        if (!content) {
          send({ type: 'error', message: 'content 必填' })
          return
        }

        // 1. 校验会话是否存在
        const conversation = await db.conversation.findUnique({
          where: { id },
          include: { agent: true },
        })
        if (!conversation) {
          send({ type: 'error', message: '会话不存在' })
          return
        }

        // 2. 保存用户消息
        const userMsg = await db.message.create({
          data: {
            conversationId: id,
            role: 'user',
            content,
            tokens: Math.ceil(content.length / 3),
          },
        })

        // 3. 获取会话历史消息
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
        const modelUsed = conversation.agent.model || 'glm-4.6'

        // 4. 调用 hermesChat 执行任务
        const { reply, workflowsExecuted, inputTokens, outputTokens, totalTokens } = await hermesChat(llmMessages, {
          temperature: conversation.agent.temperature,
          model: modelUsed,
          agentId: conversation.agentId,
          conversationId: id,
        })
        const duration = Date.now() - start

        // 5. 发送工具调用通知（工作流执行）
        for (const wf of workflowsExecuted) {
          send({
            type: 'tool_call',
            tool: 'workflow',
            args: {
              workflowName: wf.workflowName,
              success: wf.success,
              steps: wf.steps.length,
              totalTokens: wf.totalTokens,
              totalDuration: wf.totalDuration,
            },
          })
        }

        // 6. 简化：hermesChat 完成后分段发送文本片段
        // 按段落切分，模拟流式 token 输出
        const chunkSize = 40
        for (let i = 0; i < reply.length; i += chunkSize) {
          send({ type: 'token', content: reply.slice(i, i + chunkSize) })
        }

        // 7. 保存助手回复
        const assistantMsg = await db.message.create({
          data: {
            conversationId: id,
            role: 'assistant',
            content: reply,
            tokens: Math.ceil(reply.length / 3),
          },
        })

        // 8. 计算成本（元）：使用 getModelPricing 获取价格（DB 优先）
        let cost = 0
        try {
          const pricing = await getModelPricing(modelUsed)
          if (pricing) {
            cost = calculateCost(inputTokens, outputTokens, pricing.input, pricing.output)
          }
        } catch {
          // 静默失败
        }

        // 9. 记录运行（含 token 明细与成本）
        const failed = reply.startsWith('抱歉，调用模型时出错')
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

        // 10. 发送完成事件
        send({ type: 'done', reply, tokens: totalTokens })
      } catch (e) {
        send({ type: 'error', message: (e as Error).message })
      } finally {
        controller.close()
      }
    },
  })

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    },
  })
}
