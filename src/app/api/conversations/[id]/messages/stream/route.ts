import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'
import { hermesChatStream, type StreamSnapshot } from '@/lib/hermes'
import { isAuthorizationAllowedForRole, parseChatExecutionPolicy } from '@/lib/chat-execution-policy'
import { getModelPricing, calculateCost } from '@/lib/models'
import { rateLimit } from '@/lib/rate-limit'
import { resolveModel } from '@/lib/llm'
import { recordLlmCall } from '@/lib/metrics'
import { createNamedLogger } from '@/lib/logger'
import type { WorkflowExecutionResult } from '@/lib/workflow-engine'
import { getHITLManager } from '@/lib/hitl-manager'
import { createTraceContext, injectTraceHeaders, withTraceContext } from '@/lib/trace-context'
import { assessConversationComplexity } from '@/lib/memory-growth'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readJsonBody } from '@/lib/json-body'
import { safeStreamError } from '@/lib/stream-error'
import { MAX_CHAT_MESSAGE_LENGTH, CHAT_MESSAGE_TOO_LONG_MESSAGE } from '@/lib/chat-limits'

const logger = createNamedLogger('chat-stream')

export const dynamic = 'force-dynamic'
// 长任务（多轮工具调用 + 模型重试）需要更长的流式生命周期
export const maxDuration = 300

// SSE 真流式输出 LLM 回复
// body: { content: string }（用户消息）
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response

  // 速率限制：每用户每分钟 20 条消息
  const limited = await rateLimit(`chat-stream:${session.userId}`, { max: 20, windowMs: 60_000 })
  if (limited) return limited

  const { id } = await params
  const parsed = await readJsonBody<any>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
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
  const executionPolicy = parsedPolicy.policy
  const traceContext = createTraceContext(req.headers.get('traceparent'))

  const stream = new ReadableStream({
    async start(controller) {
      return withTraceContext(traceContext, async () => {
        const encoder = new TextEncoder()
        let finished = false
        const send = (data: unknown) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`))
        }
        const finish = (data: Record<string, unknown> = {}) => {
          if (finished) return
          finished = true
          send({ type: 'done', ...data, traceId: traceContext.traceId })
        }
        try {
        const content = typeof body?.content === 'string' ? body.content.trim() : ''
        // 编辑重发已在 PATCH 事务中更新并截断历史；此标志只跳过重复写入，
        // 不跳过会话归属、配额、检查点或工具审批校验。
        const skipPersistUserMessage = body?.skipPersistUserMessage === true
        const resumeRequested = body?.resume === true || content.trim() === '继续'
        if (!content.trim() && !resumeRequested) {
          send({ type: 'error', message: 'content 必填' })
          finish()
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

        // 1. 校验会话
        const conversation = await db.conversation.findUnique({
          where: { id },
          include: { agent: true },
        })
        if (!conversation) {
          send({ type: 'error', message: '会话不存在' })
          finish()
          return
        }
        if (session.role !== 'admin' && conversation.createdBy !== session.userId) {
          send({ type: 'error', message: '无权发送消息' })
          finish()
          return
        }

        // 2. 保存用户消息（“继续”/resume 为恢复指令，不重复保存）
        const isResume = resumeRequested
        let userMsg
        if (!isResume && !skipPersistUserMessage) {
          userMsg = await db.message.create({
            data: {
              conversationId: id,
              role: 'user',
              content,
              tokens: Math.ceil(content.length / 3),
            },
          })
        }

        logger.info('收到流式对话请求', {
          userId: session.userId,
          agentId: conversation.agentId,
          conversationId: id,
          isResume,
          authorization: executionPolicy.authorization ?? 'inherit',
          toolRounds: executionPolicy.toolRounds,
        })

        // 3. 获取历史消息（自适应窗口：根据对话复杂度动态调整，不超过 80 条）
        const messageCount = await db.message.count({ where: { conversationId: id } })
        // 基于对话轮次粗略评估复杂度，复杂对话保留更多历史
        const roughComplexity = assessConversationComplexity({
          turnCount: messageCount,
          toolCallDepth: 0,
          topicDiversity: messageCount > 20 ? 2 : 1,
        })
        const historyLimit = roughComplexity.tier === 'very_complex' ? 80
          : roughComplexity.tier === 'complex' ? 50
          : roughComplexity.tier === 'moderate' ? 30
          : 20
        let history = await db.message.findMany({
          where: { conversationId: id },
          orderBy: { createdAt: 'asc' },
          take: historyLimit,
        })

        // 若存在流式中断检查点则恢复上下文
        let resumeSnapshot: StreamSnapshot | undefined
        let resumeFromHistory = false
        if (isResume) {
          const checkpoint = await db.streamCheckpoint.findUnique({
            where: { agentId_conversationId: { agentId: conversation.agentId, conversationId: id } },
          })
          if (checkpoint?.snapshot) {
            try {
              resumeSnapshot = JSON.parse(checkpoint.snapshot) as StreamSnapshot
            } catch {
              // 快照解析失败则忽略
            }
          }
          if (!resumeSnapshot) {
            resumeFromHistory = true
          }
          if (resumeSnapshot?.hitlSnapshotId) {
            const hitlSnapshot = await getHITLManager().getSnapshot(resumeSnapshot.hitlSnapshotId)
            if (!hitlSnapshot || ['rejected', 'expired', 'cancelled'].includes(hitlSnapshot.status)) {
              await db.streamCheckpoint.deleteMany({
                where: { agentId: conversation.agentId, conversationId: id },
              })
              send({ type: 'error', message: '审批已拒绝、过期或取消，无法继续执行' })
              finish()
              return
            }
            if (!['approved', 'modified'].includes(hitlSnapshot.status)) {
              send({ type: 'error', message: '工具调用仍在等待审批' })
              finish()
              return
            }
            resumeSnapshot.approvedToolCall = {
              ...hitlSnapshot.pendingToolCall,
              args: hitlSnapshot.modifiedArgs || hitlSnapshot.pendingToolCall.args,
            }
          }
          // 恢复时不使用历史消息，直接使用快照中的 chatMessages
          history = []
        }

        const llmMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
          { role: 'system', content: conversation.agent.systemPrompt },
          ...history.map((m) => ({
            role: m.role as 'user' | 'assistant',
            content: m.content,
          })),
          ...(resumeFromHistory ? [{ role: 'user' as const, content: '请从上一段回复的结束位置继续。' }] : []),
        ]

        const start = Date.now()
        const modelUsed = await resolveModel(conversation.agent.model)

        // 4. 真流式调用 hermesChatStream
        let fullReply = resumeSnapshot?.fullReply ?? ''
        let fullThinking = resumeSnapshot?.fullThinking ?? ''
        let inputTokens = resumeSnapshot?.usage.inputTokens ?? 0
        let outputTokens = resumeSnapshot?.usage.outputTokens ?? 0
        let totalTokens = resumeSnapshot?.usage.totalTokens ?? 0
        let truncated = false // 回复是否因 max_tokens 截断
        let workflowsExecuted: WorkflowExecutionResult[] = []
        let aborted = false
        let hitlSnapshotId: string | undefined
        let keepCheckpoint = false
        let latestSnapshot: StreamSnapshot | undefined

        const persistSnapshot = async (snapshot: StreamSnapshot) => {
          latestSnapshot = snapshot
          await db.streamCheckpoint.upsert({
            where: { agentId_conversationId: { agentId: conversation.agentId, conversationId: id } },
            create: {
              agentId: conversation.agentId,
              conversationId: id,
              snapshot: JSON.stringify(snapshot),
            },
            update: { snapshot: JSON.stringify(snapshot) },
          })
        }

        const buildFallbackSnapshot = (): StreamSnapshot =>
          latestSnapshot ?? {
            chatMessages: llmMessages.map((message) => ({
              role: message.role,
              content: message.content,
            })),
            fullReply,
            fullThinking,
            toolTurn: 0,
            usage: { inputTokens, outputTokens, totalTokens },
          }

        try {
          for await (const chunk of hermesChatStream(llmMessages, {
            temperature: conversation.agent.temperature,
            model: modelUsed,
            agentId: conversation.agentId,
            conversationId: id,
            userId: session.userId,
            resumeSnapshot,
            executionPolicy,
            signal: req.signal,
            onCheckpoint: async (snapshot) => {
              await persistSnapshot(snapshot)
            },
          })) {
            if (chunk.type === 'token' && chunk.content) {
              fullReply += chunk.content
              send({ type: 'token', content: chunk.content })
            } else if (chunk.type === 'thinking' && chunk.content) {
              fullThinking += chunk.content
              send({ type: 'thinking', content: chunk.content })
            } else if (chunk.type === 'retry') {
              // 限流等待 / 候选切换状态，前端展示重试进度
              send({
                type: 'retry',
                content: chunk.content,
                attempt: chunk.attempt,
                maxAttempts: chunk.maxAttempts,
                delayMs: chunk.delayMs,
                retryAfter: chunk.retryAfter,
                reason: chunk.reason,
                providerName: chunk.providerName,
                modelId: chunk.modelId,
              })
            } else if (chunk.type === 'tool_call') {
              // 透传工具调用事件给前端（LLM function calling + 非 built-in 运行时工具调用）
              // callId 用于前端关联「工具开始」（result: undefined）与「工具结果」两个阶段
              send({
                type: 'tool_call',
                tool: chunk.tool,
                args: chunk.args,
                callId: chunk.callId,
                result: chunk.result,
              })
            } else if (chunk.type === 'hitl_approval_required') {
              send({
                type: 'hitl_approval_required',
                tool: chunk.tool,
                args: chunk.args,
                callId: chunk.callId,
                result: chunk.result,
              })
              const result = chunk.result as { hitlSnapshotId?: string } | undefined
              hitlSnapshotId = result?.hitlSnapshotId
              if (hitlSnapshotId) {
                keepCheckpoint = true
                const snapshot = await getHITLManager().getSnapshot(hitlSnapshotId)
                if (snapshot) {
                  const checkpoint: StreamSnapshot = {
                    chatMessages: getHITLManager().parseChatMessages(snapshot) as StreamSnapshot['chatMessages'],
                    fullReply: snapshot.fullReply,
                    fullThinking: snapshot.fullThinking,
                    toolTurn: snapshot.toolTurn,
                    usage: { inputTokens, outputTokens, totalTokens },
                    hitlSnapshotId,
                  }
                  await persistSnapshot(checkpoint)
                }
              }
            } else if (chunk.type === 'done') {
              inputTokens = chunk.usage?.inputTokens ?? 0
              outputTokens = chunk.usage?.outputTokens ?? 0
              totalTokens = chunk.usage?.totalTokens ?? 0
              if (chunk.truncated) truncated = true
              if (chunk.workflowsExecuted) {
                workflowsExecuted = chunk.workflowsExecuted as typeof workflowsExecuted
                // 发送工具调用通知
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
              }
            } else if (chunk.type === 'error') {
              keepCheckpoint = true
              await persistSnapshot(buildFallbackSnapshot()).catch(() => {})
              send({
                type: 'error',
                message: chunk.error,
                retryable: chunk.retryable,
                retryAfter: chunk.retryAfter,
              })
              finish()
              return
            }
          }
        } catch (e) {
          const err = e as Error
          if (err.name === 'AbortError' || err.message?.includes('abort') || req.signal.aborted) {
            aborted = true
            keepCheckpoint = true
            await persistSnapshot(buildFallbackSnapshot()).catch(() => {})
            send({ type: 'error', message: '流式响应被中断，可发送“继续”恢复生成' })
          } else {
            keepCheckpoint = true
            await persistSnapshot(buildFallbackSnapshot()).catch(() => {})
            logger.error('流式对话调用失败', { conversationId: id, error: err.message })
            const safe = safeStreamError(err)
            send({
              type: 'error',
              ...safe,
            })
          }
          finish()
          return
        } finally {
          if (!keepCheckpoint && !aborted && !hitlSnapshotId) {
            // 正常完成：清理检查点
            await db.streamCheckpoint.deleteMany({
              where: { agentId: conversation.agentId, conversationId: id },
            }).catch(() => {})
          }
        }

        if (hitlSnapshotId) {
          logger.info('流式对话暂停等待 HITL 审批', { agentId: conversation.agentId, conversationId: id, snapshotId: hitlSnapshotId })
          finish({ reply: fullReply, thinking: fullThinking, tokens: totalTokens, paused: true, hitlSnapshotId })
          return
        }

        const duration = Date.now() - start

        // 记录 LLM 调用指标与日志
        recordLlmCall({ duration, tokens: totalTokens, model: modelUsed, success: !aborted })
        logger.info('流式对话完成', {
          agentId: conversation.agentId,
          conversationId: id,
          userId: session.userId,
          duration,
          tokens: totalTokens,
          model: modelUsed,
          aborted,
        })

        // 客户端已经收齐模型输出，先结束 SSE，避免后续持久化延迟影响界面状态。
        finish({ reply: fullReply, thinking: fullThinking, tokens: totalTokens, truncated })

        void (async () => {
          try {
            const assistantMsg = await db.message.create({
              data: {
                conversationId: id,
                role: 'assistant',
                content: fullReply,
                tokens: Math.ceil(fullReply.length / 3),
              },
            })
            let cost = 0
            const pricing = await getModelPricing(modelUsed)
            if (pricing) cost = calculateCost(inputTokens, outputTokens, pricing.input, pricing.output)

            const failed = fullReply.startsWith('抱歉') && fullReply.includes('出错')
            await db.agentRun.create({
              data: {
                agentId: conversation.agentId,
                status: aborted ? 'interrupted' : failed ? 'failed' : 'success',
                tokensUsed: totalTokens || ((userMsg?.tokens ?? 0) + assistantMsg.tokens),
                inputTokens,
                outputTokens,
                duration,
                model: modelUsed,
                cost,
                snapshot: aborted ? JSON.stringify(resumeSnapshot) : undefined,
              },
            })
            await db.agent.update({
              where: { id: conversation.agentId },
              data: { totalRuns: { increment: 1 } },
            })
            await db.conversation.update({ where: { id }, data: { updatedAt: new Date() } })
          } catch (error) {
            logger.error('流式对话完成后的持久化失败', {
              agentId: conversation.agentId,
              conversationId: id,
              error: error instanceof Error ? error.message : String(error),
            })
          }
        })()
        } catch (e) {
          logger.error('流式对话处理异常', { conversationId: id, error: e instanceof Error ? e.message : String(e) })
          send({ type: 'error', message: '对话处理异常，请稍后重试' })
          finish()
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
      'X-Accel-Buffering': 'no', // 禁用 Nginx 缓冲，确保真流式
      'X-Trace-Id': traceContext.traceId,
    }),
  })
}
