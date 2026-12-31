// ====================================================
// Hermes 运行时：底座 LLM 调用层（精简版）
// 所有对话默认经过 Hermes 主管智能体，具备：
// 1. 记忆系统（跨会话上下文注入）
// 2. 工作流工具（@工作流名 触发链式执行）
// 3. 智能体调度（@智能体名 路由到对应 agent 配置）
// 4. 统一 Markdown + a2ui 输出
//
// 拆分后的模块：
// - execution/context-compiler.ts：多源上下文编译与预算报告
// - execution/budget-planner.ts：自适应 Token 与复杂度预算规划
// - execution/tool-executor.ts：治理型工具执行网关（MoonBit 约束 + HITL + MCP v2）
// - execution/post-turn-pipeline.ts：MoonBit 确定性验证与回合后置异步进化管道
// - workflow-engine.ts：工作流解析/执行/结果格式化
// - memory-context.ts：记忆上下文构建/任务提取
// ====================================================

import {
  autoSaveArtifacts,
  checkToolCallConstraint,
  compileExecutionContext,
  executeGovernedToolBatch,
  loadAgentRuntimeConfig,
  planExecutionBudget,
  schedulePostTurnLifecycle,
  sedimentExperience,
  verifyReplyQuality,
  type PendingToolCallItem,
} from '@/lib/execution'
import { streamChatCompletion, resolveModel, type StreamChunk, type ChatMessage, type OpenAITool } from '@/lib/llm'
import { classifyLlmError, computeRetryDelayMs } from '@/lib/llm-retry'
import { executeWithRuntime, type RuntimeType, type RuntimeOptions } from '@/lib/runtime'
import { executeTool, getToolsForAgent, listBuiltinTools, type ToolDefinition } from '@/lib/tools'
import { createNamedLogger } from '@/lib/logger'
import {
  parseWorkflowMentions,
  resolveWorkflow,
  executeWorkflow,
  formatWorkflowResult,
  type WorkflowExecutionResult
} from '@/lib/workflow-engine'
import { createMemoryCheckpoint } from '@/lib/memory-growth'
import { createConstraintEngine } from '@/lib/constraint'
import { getTraceManager } from '@/lib/otel-exporter'
import type { TokenOptimizationScope } from '@/lib/token-optimization'
import { recordTokenOptimizationRun } from '@/lib/token-optimization-service'
import { ToolLoopProgressTracker } from '@/lib/tool-loop-progress'
import { compactSessionHistory } from '@/lib/execution/session-compaction'
import type { EvolutionCandidateConfig } from '@/lib/evolution/types'
import type { ChatExecutionPolicy, ChatToolRoundSetting } from '@/lib/chat-execution-policy'

const logger = createNamedLogger('hermes')

export const HERMES_SYSTEM_PROMPT = `你是 Hermes 主管智能体，本平台的底座运行时。你具备以下核心能力：

## 记忆系统
你会记住用户在本次及历史对话中提到的偏好、上下文与决策，并在后续回复中主动引用，保持连贯性。

## 工作流工具
用户可以在消息中用 @工作流名 引用已保存的工作流模板，你会自动触发该工作流（按拓扑顺序链式调用多个智能体），并将执行结果整合到回复中。
工作流执行结果会以 "🔧 工作流执行结果" 区块展示，你需要基于该结果给出总结与分析。

## 智能体调度
当任务需要特定能力（研究/编码/分析/创意）时，你可以建议用户切换到对应智能体，或在工作流中编排多智能体协作。

## 输出规范
- 使用 Markdown 排版（标题/列表/表格/代码块）
- 可使用 a2ui 富 UI 卡片输出结构化信息（\`\`\`a2ui 代码块内含 JSON）
- 调度其他智能体时在末尾标注 "📎 调度：[智能体名]"
- 保持专业、简洁、有条理

## 工作空间
你拥有独立的工作空间（workspaces/{agentId}/），包含以下子目录：
- output/ — 你的输出产物（生成的代码、报告、笔记等）
- memory/ — 记忆文件
- skills/ — 技能文件
- tools/ — 工具脚本
当你的回复包含完整代码块（如 Python/TypeScript/JSON 等），系统会自动将其保存到 output/ 目录，用户可在工作空间中查看和管理。`

export interface HermesOptions {
  model?: string
  temperature?: number
  agentId?: string // 当前对话绑定的智能体（用于读取其配置）
  conversationId?: string // 当前会话 ID（用于排除自身，避免记忆循环）
  userId?: string // 发起对话的用户，用于隔离工作流等用户资源
  tokenScope?: TokenOptimizationScope
  // 流式中断断点续跑
  resumeSnapshot?: StreamSnapshot // 恢复已有检查点继续生成
  onCheckpoint?: (_snapshot: StreamSnapshot) => void | Promise<void> // 每轮工具循环后回调检查点
  // 会话压缩：触发预算（字符数），缺省使用内置默认值
  compactionBudgetChars?: number
  evolutionOverrides?: EvolutionCandidateConfig | null
  evaluationMode?: boolean
  executionPolicy?: ChatExecutionPolicy
  signal?: AbortSignal
  // 任务循环等后台执行器：重试耗尽后抛出原始错误，便于持久化为可恢复的 paused 状态
  throwOnError?: boolean
}

// 流式中断检查点快照
export interface StreamSnapshot {
  chatMessages: Array<{ role: 'system' | 'user' | 'assistant' | 'tool'; content: string; tool_calls?: unknown[]; tool_call_id?: string }>
  fullReply: string
  fullThinking: string
  toolTurn: number
  usage: { inputTokens: number; outputTokens: number; totalTokens: number }
  hitlSnapshotId?: string
  approvedToolCall?: { name: string; args: Record<string, unknown>; callId: string }
}

// 重新导出工作流类型（向后兼容）
export type { WorkflowExecutionResult }
export { parseWorkflowMentions, resolveWorkflow, executeWorkflow, formatWorkflowResult }

// ====================================================
// 工具定义转换：ToolDefinition（内置格式）→ OpenAITool（OpenAI function calling 格式）
// 让 LLM 原生决定何时调用工具，而非用文本协议解析
// ====================================================
function convertToolsToOpenAI(tools: ToolDefinition[]): OpenAITool[] {
  return tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: {
        type: 'object',
        properties: Object.fromEntries(
          t.parameters.map((p) => [p.name, { type: p.type, description: p.description }])
        ),
        required: t.parameters.filter((p) => p.required).map((p) => p.name),
      },
    },
  }))
}

const UNLIMITED_RUNTIME_TURNS = 10_000

function resolveRuntimeMaxTurns(setting?: ChatToolRoundSetting): number | undefined {
  if (!setting) {
    return undefined
  }
  if (setting.mode === 'unlimited') return UNLIMITED_RUNTIME_TURNS
  if (setting.mode === 'limited' && typeof setting.maxRounds === 'number') {
    return setting.maxRounds
  }
  return undefined
}

// ====================================================
// 前置软拷问（借鉴 scale-engine Context Grill）
// 仅对复杂任务触发，让 LLM 先复述确认理解；不阻塞用户交互
// ====================================================

// 检测是否为复杂任务（需要前置确认）
function isComplexTask(userMessage: string): boolean {
  const complexPatterns = [
    /重构|重写|修复|实现|开发|创建.*系统|设计.*架构|排查.*问题|优化.*性能/i,
    /refactor|rewrite|fix|implement|develop|design|architect/i,
  ]
  return complexPatterns.some((p) => p.test(userMessage))
}

// ====================================================
// Hermes 统一入口：对话消息处理
// ====================================================
export async function hermesChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: HermesOptions = {}
): Promise<{ reply: string; workflowsExecuted: WorkflowExecutionResult[]; inputTokens: number; outputTokens: number; totalTokens: number }> {
  const { temperature: requestedTemperature = 0.7, agentId, conversationId } = options
  const temperature = options.evolutionOverrides?.temperature ?? requestedTemperature
  const model = options.model || await resolveModel()

  // 启动 OTEL Trace
  const tracer = getTraceManager()
  const otTrace = tracer.startAgentTrace(agentId || '', options.userId || '', messages[messages.length - 1]?.content || '')

  // 长会话结构化压缩：接近预算时折叠较早消息，同步路径与流式路径保持一致
  const compaction = compactSessionHistory(messages, {
    keepRecent: 8,
    budgetChars: options.compactionBudgetChars,
  })
  if (compaction.compacted) {
    messages = compaction.messages as typeof messages
    logger.info('会话已压缩', {
      agentId,
      conversationId,
      droppedMessages: compaction.droppedMessages,
      originalChars: compaction.originalChars,
      compactedChars: compaction.compactedChars,
      pinnedFacts: compaction.pinnedFacts.length,
    })
  }

  const { runtimeType: resolvedRuntimeType, runtimeConfig } = await loadAgentRuntimeConfig(agentId)
  const runtimeType = options.evaluationMode ? 'built-in' : resolvedRuntimeType as RuntimeType
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')
  const {
    systemPrompt: fullSystemPrompt,
    stablePrefix,
    workflowsExecuted,
    sources: contextSources,
    retrievalEvidence,
  } =
    await compileExecutionContext({
      agentId,
      conversationId,
      userId: options.userId,
      messages,
      defaultSystemPrompt: HERMES_SYSTEM_PROMPT,
      trace: otTrace,
      evolutionOverrides: options.evolutionOverrides,
      evaluationMode: options.evaluationMode,
    })

  const budgetPlan = await planExecutionBudget({
    agentId,
    conversationId,
    tokenScope: options.tokenScope,
    systemPrompt: fullSystemPrompt,
    stablePrefix,
    messages,
    toolRounds: options.executionPolicy?.toolRounds,
  })
  const { tokenPlan, runtimeMessages, fallbackUsed } = budgetPlan
  if (tokenPlan.status === 'budget_exceeded') {
    throw new Error(`Token 预算不足：${tokenPlan.reason}`)
  }

  logger.info('上下文编译完成', {
    agentId,
    conversationId,
    sources: contextSources.map((source) => ({
      name: source.name,
      included: source.included,
      bytes: source.bytes,
      durationMs: source.durationMs,
    })),
    totalContextBytes: fullSystemPrompt.length,
  })

  // 5. 通过运行时注册表执行
  let modelConfig: RuntimeOptions['modelConfig'] | undefined
  if (runtimeType !== 'built-in') {
    try {
      const { getPlatformModelConfig } = await import('@/lib/llm')
      const cfg = await getPlatformModelConfig(model)
      if (cfg) {
        modelConfig = {
          model: cfg.model,
          baseUrl: cfg.baseUrl,
          apiKey: cfg.apiKey,
          provider: cfg.provider,
        }
      }
    } catch {
      // 获取平台模型配置失败，CLI 将使用自身配置
    }
  }

  const runtimeOptions: RuntimeOptions = {
    model,
    temperature,
    systemPrompt: fullSystemPrompt,
    timeout: runtimeConfig.timeout as number | undefined,
    maxTurns: resolveRuntimeMaxTurns(options.executionPolicy?.toolRounds),
    workingDir: runtimeConfig.workingDir as string | undefined,
    provider: runtimeConfig.provider as string | undefined,
    hermesProfile: runtimeConfig.hermesProfile as string | undefined,
    openclawAgent: runtimeConfig.openclawAgent as string | undefined,
    disableTools: Array.isArray(runtimeConfig.disableTools) ? (runtimeConfig.disableTools as string[]) : undefined,
    extraArgs: Array.isArray(runtimeConfig.extraArgs) ? (runtimeConfig.extraArgs as string[]) : undefined,
    modelConfig,
    fallbackToBuiltin: true,
    agentId,
  }

  let reply = ''
  let inputTokens = 0
  let outputTokens = 0
  let totalTokens = 0
  let retryCount = 0
  let qualityStatus: 'PASS' | 'FAIL' | 'UNAVAILABLE' = 'UNAVAILABLE'
  const MAX_RETRY = 2 // 最多重试 2 次（含首次共 3 次调用）

  // 执行闭环：调用 → 验证 → 失败重试（降温度）→ 仍失败沉淀经验
  while (retryCount < MAX_RETRY) {
    try {
      // 第 2 次起降低温度重试（避免高温随机性导致的输出不稳定）
      const attemptOptions = retryCount > 0
        ? { ...runtimeOptions, temperature: Math.max(0.2, (runtimeOptions.temperature ?? 0.7) - 0.3) }
        : runtimeOptions
      const llmStartedAt = Date.now()
      const result = await executeWithRuntime(runtimeType, runtimeMessages, attemptOptions)
      tracer.traceLLMCall(
        otTrace,
        model,
        result.inputTokens ?? 0,
        result.outputTokens ?? 0,
        Date.now() - llmStartedAt,
        undefined,
        { inputEstimated: tokenPlan.inputTokensEstimated, baselineInputEstimated: tokenPlan.baselineInputTokensEstimated, policyVersion: tokenPlan.strategyVersion },
      ).catch(() => {})
      reply = result.content
      inputTokens = result.inputTokens ?? 0
      outputTokens = result.outputTokens ?? 0
      totalTokens = result.totalTokens ?? 0

      // 结果验证（MoonBit 确定性验证器）
      const validation = verifyReplyQuality(reply, lastUserMsg?.content || '')
      if (validation.valid) {
        qualityStatus = 'PASS'
        // 验证通过，但有 warning 时记录日志（不重试）
        if (validation.issues.length > 0) {
          logger.warn('回复验证有 warning', { agentId, issues: validation.issues })
        }
        break
      }

      // 验证失败（error 级别）：决定是否重试
      if (retryCount < MAX_RETRY - 1) {
        logger.warn('回复验证失败，准备重试', {
          agentId, attempt: retryCount + 1, issues: validation.issues,
        })
        retryCount++
        continue
      }

      // 已达重试上限，仍失败：沉淀经验
      logger.error('回复验证最终失败', { agentId, issues: validation.issues })
      qualityStatus = 'FAIL'
      if (agentId && conversationId && lastUserMsg) {
        sedimentExperience(agentId, conversationId, {
          userMessage: lastUserMsg.content,
          reply,
          issues: validation.issues,
        }).catch(() => {})
      }
      break
    } catch (e) {
      const error = e as Error
      const errMsg = error.message
      const info = classifyLlmError(error)
      logger.error('运行时调用失败', {
        runtimeType,
        attempt: retryCount + 1,
        error: errMsg,
        category: info.category,
        retryable: info.retryable,
      })
      // 可重试错误：退避后降低温度重试（尊重 Retry-After，但有等待上限）
      if (info.retryable && retryCount < MAX_RETRY - 1) {
        retryCount++
        const delayMs = computeRetryDelayMs(retryCount, info.retryAfterMs)
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        continue
      }
      if (options.throwOnError) throw error
      // 达到重试上限：返回错误并沉淀经验
      reply = `抱歉，运行时「${runtimeType}」连续 ${MAX_RETRY} 次调用均失败：${errMsg}`
      if (agentId && conversationId && lastUserMsg) {
        sedimentExperience(agentId, conversationId, {
          userMessage: lastUserMsg.content,
          reply,
          error: errMsg,
        }).catch(() => {})
      }
      break
    }
  }

  // 6. 如果有工作流执行，在回复末尾追加调度标注
  if (workflowsExecuted.length > 0) {
    const agentNames = [...new Set(workflowsExecuted.flatMap((w) => w.steps.map((s) => s.agentName)))]
    reply += `\n\n📎 调度：${agentNames.join('、')}`
  }

  if (!options.evaluationMode) {
    schedulePostTurnLifecycle({
      agentId,
      conversationId,
      userMessage: lastUserMsg?.content,
      reply,
      messages,
      contextSources,
      retrievalEvidence,
    })
  }

  tracer.endAgentTrace(otTrace, reply, 'completed').catch(() => {})
  if (!options.evaluationMode) recordTokenOptimizationRun({
    policyId: budgetPlan.policyId,
    policy: budgetPlan.policy,
    plan: tokenPlan,
    agentId,
    userId: options.userId,
    traceId: otTrace.traceId,
    inputActual: inputTokens,
    outputActual: outputTokens,
    fallbackUsed,
    qualityStatus,
    taskTier: budgetPlan.taskTier,
    compressionProfile: budgetPlan.compressionProfile,
    promptCacheKey: budgetPlan.promptCacheKey,
    model,
  }).catch(() => {})

  return { reply, workflowsExecuted, inputTokens, outputTokens, totalTokens }
}

// ====================================================
// Hermes 流式入口：hermesChatStream
// 真流式输出，逐 token yield
// ====================================================
export async function* hermesChatStream(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: HermesOptions = {}
): AsyncGenerator<StreamChunk & { workflowsExecuted?: WorkflowExecutionResult[]; thinking?: string; validation?: { severity: 'ok' | 'warn' | 'error'; issues: string[] } }> {
  const { temperature = 0.7, agentId, conversationId } = options
  const model = options.model || await resolveModel()

  logger.info('流式对话开始', {
    agentId,
    conversationId,
    model,
    messageCount: messages.length,
  })

  // 启动 OTEL Trace
  const tracer = getTraceManager()
  const otTrace = tracer.startAgentTrace(agentId || '', options.userId || '', messages[messages.length - 1]?.content || '')

  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')

  // 长会话结构化压缩：接近预算时将较早消息折叠为确定性摘要并保留关键事实
  const compaction = compactSessionHistory(messages, {
    keepRecent: 8,
    budgetChars: options.compactionBudgetChars,
  })
  if (compaction.compacted) {
    messages = compaction.messages as typeof messages
    logger.info('会话已压缩', {
      agentId,
      conversationId,
      droppedMessages: compaction.droppedMessages,
      originalChars: compaction.originalChars,
      compactedChars: compaction.compactedChars,
      pinnedFacts: compaction.pinnedFacts.length,
    })
  }
  const {
    systemPrompt: initialSystemPrompt,
    stablePrefix,
    workflowsExecuted,
    sources: contextSources,
    retrievalEvidence,
  } = await compileExecutionContext({
    agentId,
    conversationId,
    userId: options.userId,
    messages,
    defaultSystemPrompt: HERMES_SYSTEM_PROMPT,
    trace: otTrace,
  })
  let fullSystemPrompt = initialSystemPrompt
  const {
    runtimeType: resolvedRuntimeType,
    runtimeConfig,
    agentName,
    agentType,
  } = await loadAgentRuntimeConfig(agentId)
  const runtimeType = resolvedRuntimeType as RuntimeType

  logger.info('上下文编译完成', {
    agentId,
    conversationId,
    sources: contextSources.map((source) => ({
      name: source.name,
      included: source.included,
      bytes: source.bytes,
      durationMs: source.durationMs,
    })),
    totalContextBytes: fullSystemPrompt.length,
  })

  logger.info('智能体元信息', {
    agentId,
    conversationId,
    runtimeType,
    agentName,
    agentType,
  })

  // 前置软拷问（零延迟结构化指令）：不阻塞首字流式输出，要求模型先复述确认再执行
  if (lastUserMsg && isComplexTask(lastUserMsg.content)) {
    fullSystemPrompt += `\n\n## 任务理解确认（软拷问）\n这是一个复杂工程任务。请先用一句话复述用户的核心需求并列出关键执行步骤（不超过 3 条），再直接推进执行与验证。`
  }

  // 执行 pre_message Hook（借鉴 scale-engine Shield）
  if (lastUserMsg) {
    try {
      const { runHooks } = await import('@/lib/agent-hooks')
      const hookResult = await runHooks('pre_message', {
        agentId: agentId || '',
        agentName,
        agentType,
        userMessage: lastUserMsg.content,
      })
      if (!hookResult.allowed) {
        // Hook 拒绝，返回拦截消息
        const rejectMsg = hookResult.reason || '请求被安全策略拦截'
        yield { type: 'token', content: rejectMsg }
        yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }
        return
      }
      if (hookResult.injectPrompt) {
        fullSystemPrompt += `\n\n${hookResult.injectPrompt}`
      }
    } catch {
      // Hook 执行失败不阻塞主流程
    }
  }

  // 4. 预算与复杂度规划
  const budgetPlan = await planExecutionBudget({
    agentId,
    conversationId,
    tokenScope: options.tokenScope,
    systemPrompt: fullSystemPrompt,
    stablePrefix,
    messages,
    toolRounds: options.executionPolicy?.toolRounds,
  })
  const { tokenPlan, runtimeMessages, fallbackUsed } = budgetPlan
  if (tokenPlan.status === 'budget_exceeded') {
    yield { type: 'error', error: `Token 预算不足：${tokenPlan.reason}` }
    yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }
    return
  }

  // 非 built-in 运行时：走 executeWithRuntime 后分段 yield
  if (runtimeType !== 'built-in') {
    let modelConfig: RuntimeOptions['modelConfig'] | undefined
    try {
      const { getPlatformModelConfig } = await import('@/lib/llm')
      const cfg = await getPlatformModelConfig(model)
      if (cfg) {
        modelConfig = { model: cfg.model, baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, provider: cfg.provider }
      }
    } catch (e) {
      console.warn('[Hermes] getPlatformModelConfig failed:', (e as Error).message)
    }

    const runtimeOptions: RuntimeOptions = {
      model, temperature, systemPrompt: fullSystemPrompt,
      timeout: runtimeConfig.timeout as number | undefined,
      maxTurns: resolveRuntimeMaxTurns(options.executionPolicy?.toolRounds),
      workingDir: runtimeConfig.workingDir as string | undefined,
      provider: runtimeConfig.provider as string | undefined,
      hermesProfile: runtimeConfig.hermesProfile as string | undefined,
      openclawAgent: runtimeConfig.openclawAgent as string | undefined,
      disableTools: Array.isArray(runtimeConfig.disableTools) ? (runtimeConfig.disableTools as string[]) : undefined,
      extraArgs: Array.isArray(runtimeConfig.extraArgs) ? (runtimeConfig.extraArgs as string[]) : undefined,
      modelConfig, fallbackToBuiltin: true, agentId,
    }

    try {
      const llmStartedAt = Date.now()
      const result = await executeWithRuntime(runtimeType, runtimeMessages, runtimeOptions)
      tracer.traceLLMCall(
        otTrace,
        model,
        result.inputTokens ?? 0,
        result.outputTokens ?? 0,
        Date.now() - llmStartedAt,
        undefined,
        { inputEstimated: tokenPlan.inputTokensEstimated, baselineInputEstimated: tokenPlan.baselineInputTokensEstimated, policyVersion: tokenPlan.strategyVersion },
      ).catch(() => {})
      let reply = result.content
      if (workflowsExecuted.length > 0) {
        const agentNames = [...new Set(workflowsExecuted.flatMap((w) => w.steps.map((s) => s.agentName)))]
        reply += `\n\n📎 调度：${agentNames.join('、')}`
      }
      // 非 built-in 路径：先输出思考内容（hermes 非流式链路本身没有 thinking 位置，这里补上）
      if (result.thinking) {
        yield { type: 'thinking', content: result.thinking }
      }
      // 透传运行时使用的工具列表（非 built-in 运行时内部执行了 ReAct 工具调用，这里把工具名透传给前端）
      if (result.toolsUsed && result.toolsUsed.length > 0) {
        for (const toolName of result.toolsUsed) {
          yield { type: 'tool_call', tool: toolName, args: undefined, result: undefined }
        }
      }
      // 接入物理约束引擎：检测运行时回复是否偷懒/幻觉/过早终止
      const runtimeConstraintEngine = createConstraintEngine({ agentId: agentId || '' })
      try {
        const constraintResult = await runtimeConstraintEngine.run(
          () => reply,
          { action: 'llm_response' }
        )
        if (constraintResult.detections.length > 0) {
          const severe = constraintResult.detections.filter(
            (d) => d.severity === 'critical' || d.severity === 'high'
          )
          if (severe.length > 0) {
            reply += `\n\n---\n🚫 物理约束检测：${severe.map((d) => d.message).join('；')}`
          }
          logger.warn('运行时回复触发约束检测', {
            agentId,
            detections: constraintResult.detections.map((d) => `${d.severity}:${d.message}`),
          })
        }
      } catch (e) {
        // 约束引擎调用失败不阻塞对话流程
        logger.warn('约束引擎调用失败（runtime）', { agentId, error: (e as Error).message })
      }
      const chunkSize = 40
      for (let i = 0; i < reply.length; i += chunkSize) {
        yield { type: 'token', content: reply.slice(i, i + chunkSize) }
      }
      // 先发 done，让前端立即收到完成信号（不被后续异步操作阻塞）
       yield {
        type: 'done',
        usage: {
          inputTokens: result.inputTokens ?? 0,
          outputTokens: result.outputTokens ?? 0,
          totalTokens: result.totalTokens ?? 0,
        },
        workflowsExecuted,
         thinking: result.thinking || '',
       }
       recordTokenOptimizationRun({
         policyId: budgetPlan.policyId,
          policy: budgetPlan.policy,
         plan: tokenPlan,
         agentId,
         userId: options.userId,
         traceId: otTrace.traceId,
         inputActual: result.inputTokens,
         outputActual: result.outputTokens,
          fallbackUsed,
          taskTier: budgetPlan.taskTier,
          compressionProfile: budgetPlan.compressionProfile,
          promptCacheKey: budgetPlan.promptCacheKey,
         model,
       }).catch(() => {})
      // done 之后的异步操作（不阻塞流式）
      // 自动将回复中的代码块保存到工作空间
      if (agentId && reply) {
        autoSaveArtifacts(agentId, reply, conversationId).catch((e) =>
          logger.warn('工作空间自动保存失败', { agentId, error: (e as Error).message })
        )
      }
    } catch (e) {
      yield { type: 'error', error: `运行时「${runtimeType}」调用出错：${(e as Error).message}` }
      // 补发 done 确保前端退出流式循环
      yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }
    }
    return
  }

  // 5. built-in 运行时：真流式 + 工具执行循环
  // 接入物理约束引擎：9 大反惰性检测器在工具调用与 LLM 回复节点生效
  // 工具调用全链路流式：LLM 声明 tool_call → 立即 yield「工具开始」→ executeTool() → yield「工具结果」→ 追加 tool role 消息 → 再次调用 LLM → 直到无 tool_call
  const constraintEngine = createConstraintEngine({
    agentId: agentId || '',
    // 不设 FSM 转换次数硬上限，由工具循环进展检测决定何时停止。
    maxTransitions: Number.MAX_SAFE_INTEGER,
  })

  // 构建 OpenAI function calling 工具定义（内置 + 已连接 MCP 工具，去重合并）
  let availableToolDefs: ToolDefinition[] = []
  try {
    const agentTools = await getToolsForAgent(agentId || '')
    const seenNames = new Set<string>()
    for (const tool of agentTools) {
      if (!seenNames.has(tool.definition.name)) {
        seenNames.add(tool.definition.name)
        availableToolDefs.push(tool.definition)
      }
    }
  } catch {
    availableToolDefs = listBuiltinTools()
  }
  if (availableToolDefs.length === 0) {
    availableToolDefs = listBuiltinTools()
  }
  const openaiTools = convertToolsToOpenAI(availableToolDefs)

  // 可变消息列表（支持 tool role 消息追加，驱动多轮工具循环）
  let chatMessages: ChatMessage[] = runtimeMessages.map((m) => ({
    role: m.role,
    content: m.content,
  }))

  // 流式中断断点续跑：若提供检查点，恢复上下文
  let toolTurn = 0
  let fullReply = options.resumeSnapshot?.fullReply ?? ''
  let fullThinking = options.resumeSnapshot?.fullThinking ?? ''
  const usage = options.resumeSnapshot?.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
  let hitlPaused = false
  let activeTurnReply = ''
  if (options.resumeSnapshot?.chatMessages) {
    chatMessages = options.resumeSnapshot.chatMessages as ChatMessage[]
    toolTurn = options.resumeSnapshot.toolTurn
    logger.info('从检查点恢复', {
      agentId,
      conversationId,
      toolTurn,
      fullReplyLength: fullReply.length,
    })
  }

  const saveCheckpoint = async () => {
    if (!options.onCheckpoint) return
    // 纯文本生成中途中断时，把已生成内容写入上下文并提示续写，避免恢复后从头重复输出。
    const lastMessage = chatMessages[chatMessages.length - 1]
    const snapshotMessages: StreamSnapshot['chatMessages'] =
      activeTurnReply && lastMessage?.role !== 'tool'
        ? [
            ...chatMessages.map((m) => ({
              role: m.role,
              content: m.content,
              ...(m.tool_calls ? { tool_calls: m.tool_calls } : {}),
              ...(m.tool_call_id ? { tool_call_id: m.tool_call_id } : {}),
            })),
            { role: 'assistant', content: activeTurnReply },
            {
              role: 'user',
              content: '请从上面回复中断的位置继续输出剩余内容，不要重复已输出的部分。',
            },
          ]
        : (chatMessages as StreamSnapshot['chatMessages'])
    try {
      await options.onCheckpoint({
        chatMessages: snapshotMessages,
        fullReply,
        fullThinking,
        toolTurn,
        usage,
      })
    } catch (error) {
      logger.warn('保存流式检查点失败', {
        agentId,
        conversationId,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  try {
    let lastChunkTruncated = false
    const allToolCalls: Array<{ name: string; arguments: Record<string, unknown>; result: string; success: boolean; durationMs: number }> = []

    // 审批后的续接先补齐原始 tool role 消息，再让模型继续生成。
    const approvedToolCall = options.resumeSnapshot?.approvedToolCall
    if (approvedToolCall) {
      try {
        const result = await executeTool(agentId || '', approvedToolCall.name, approvedToolCall.args)
        yield {
          type: 'tool_call',
          tool: approvedToolCall.name,
          args: approvedToolCall.args,
          callId: approvedToolCall.callId,
          result,
        }
        allToolCalls.push({
          name: approvedToolCall.name,
          arguments: approvedToolCall.args,
          result: result.output.slice(0, 500),
          success: result.success,
          durationMs: 0,
        })
        chatMessages.push({
          role: 'tool',
          content: JSON.stringify(result),
          tool_call_id: approvedToolCall.callId,
        })
      } catch (e) {
        const result = { success: false, output: '', error: (e as Error).message }
        yield {
          type: 'tool_call',
          tool: approvedToolCall.name,
          args: approvedToolCall.args,
          callId: approvedToolCall.callId,
          result,
        }
        chatMessages.push({
          role: 'tool',
          content: JSON.stringify(result),
          tool_call_id: approvedToolCall.callId,
        })
      }
    }

    // 工具执行循环：由预算规划层提供自适应轮次上限与 MoonBit 进展评估
    const loopProgress = new ToolLoopProgressTracker(budgetPlan.maxToolRounds)
    while (true) {
      toolTurn++
      let turnHasToolCall = false
      let turnReply = ''
      activeTurnReply = ''
      const llmCallStartTime = Date.now()
      let llmSpanRecorded = false
      const pendingToolCalls: PendingToolCallItem[] = []

      for await (const chunk of streamChatCompletion(chatMessages, {
        model,
        temperature,
        tools: openaiTools,
        maxTokens: tokenPlan.outputBudget,
        agentId,
        signal: options.signal,
      })) {
        if (chunk.type === 'token' && chunk.content) {
          fullReply += chunk.content
          turnReply += chunk.content
          activeTurnReply = turnReply
          yield { type: 'token', content: chunk.content }
        } else if (chunk.type === 'thinking' && chunk.content) {
          // 透传思考链内容，前端 ThinkingBlock 流式渲染
          fullThinking += chunk.content
          yield { type: 'thinking', content: chunk.content }
        } else if (chunk.type === 'retry') {
          // 透传限流等待/候选切换状态，前端可展示重试进度
          yield chunk
        } else if (chunk.type === 'tool_call') {
          const constraintOutcome = await checkToolCallConstraint(
            constraintEngine,
            agentId,
            chunk.tool,
            chunk.args,
            chunk.result
          )
          if (constraintOutcome.blocked) {
            yield { type: 'error', error: `工具调用被物理约束拦截：${constraintOutcome.reason}` }
            logger.warn('工具调用被约束拦截', {
              agentId,
              tool: chunk.tool,
              reason: constraintOutcome.reason,
            })
            continue
          }

          // 2. 立即 yield「工具开始」事件（result: undefined，前端显示"进行中"占位）
          const callId = chunk.callId || `call_${toolTurn}_${pendingToolCalls.length}`
          yield { type: 'tool_call', tool: chunk.tool, args: chunk.args, callId, result: undefined }

          // 3. 收集到 pendingToolCalls，done 后统一执行
          pendingToolCalls.push({
            id: callId,
            name: chunk.tool || '',
            args: chunk.args && typeof chunk.args === 'object'
              ? (chunk.args as Record<string, unknown>)
              : {},
          })
          turnHasToolCall = true
        } else if (chunk.type === 'done' && chunk.usage) {
          usage.inputTokens += chunk.usage.inputTokens
          usage.outputTokens += chunk.usage.outputTokens
          usage.totalTokens += chunk.usage.totalTokens
          if (chunk.truncated) lastChunkTruncated = true

          // LLM 调用 Span（使用本次流式 LLM 调用实际耗时，仅记录一次）
          if (!llmSpanRecorded) {
            llmSpanRecorded = true
            tracer.traceLLMCall(otTrace, model,
              chunk.usage.inputTokens, chunk.usage.outputTokens,
              Date.now() - llmCallStartTime, 'stop',
              { inputEstimated: tokenPlan.inputTokensEstimated, baselineInputEstimated: tokenPlan.baselineInputTokensEstimated, policyVersion: tokenPlan.strategyVersion }
            ).catch(() => {})
          }
        } else if (chunk.type === 'error') {
          await saveCheckpoint()
          yield {
            type: 'error',
            error: chunk.error,
            retryable: chunk.retryable,
            retryAfter: chunk.retryAfter,
          }
          yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }
          return
        }
      }

      // 本轮无工具调用：LLM 已给出最终回复，退出循环
      if (!turnHasToolCall) break

      // 追加 assistant 消息（含所有 tool_calls），快照需要完整上下文
      chatMessages.push({
        role: 'assistant',
        content: turnReply || '',
        tool_calls: pendingToolCalls.map((tc) => ({
          id: tc.id,
          type: 'function' as const,
          function: { name: tc.name, arguments: JSON.stringify(tc.args) },
        })),
      })

      const batchExecution = executeGovernedToolBatch({
        agentId,
        conversationId,
        toolTurn,
        pendingToolCalls,
        chatMessages,
        fullReply,
        fullThinking,
        trace: otTrace,
        authorizationMode: options.executionPolicy?.authorization ?? undefined,
      })
      let batchStep = await batchExecution.next()
      while (!batchStep.done) {
        yield batchStep.value
        batchStep = await batchExecution.next()
      }
      const { toolResults, blockedCallIds } = batchStep.value

      // yield「工具结果」事件并追加 tool role 消息（仅实际执行的工具）
      logger.info('工具执行完成', {
        agentId,
        conversationId,
        toolTurn,
        tools: pendingToolCalls.map((tc) => tc.name),
        blocked: blockedCallIds.size,
      })
      for (const tc of pendingToolCalls) {
        if (blockedCallIds.has(tc.id)) continue
        const r = toolResults.find((x) => x.callId === tc.id)
        if (!r) continue
        yield { type: 'tool_call', tool: tc.name, args: tc.args, callId: tc.id, result: r.result }
        allToolCalls.push({
          name: tc.name,
          arguments: tc.args,
          result: r.result.output.slice(0, 500),
          success: r.result.success,
          durationMs: r.durationMs,
        })
        chatMessages.push({
          role: 'tool',
          content: JSON.stringify(r.result),
          tool_call_id: tc.id,
        })
      }
      // 有被 HITL 阻塞的工具时跳出循环，等待审批后通过快照续接
      if (blockedCallIds.size > 0) {
        hitlPaused = true
        yield { type: 'token', content: '\n\n⏸️ 工具调用已暂停，等待审批…' }
        break
      }
      const loopStopReason = loopProgress.record(toolResults.map((item) => ({
        tool: item.name,
        args: item.args,
        success: item.result.success,
        output: item.result.output,
        error: item.result.error,
      })))
      if (loopStopReason) {
        const notice = `\n\n工具循环已停止：${loopStopReason}`
        yield { type: 'token', content: notice }
        fullReply += notice
        logger.warn('工具循环停止', { agentId, conversationId, toolTurn, reason: loopStopReason })
        break
      }
      // 循环继续：LLM 基于工具结果再次回复
      if (options.onCheckpoint) {
        await options.onCheckpoint({
          chatMessages: chatMessages as StreamSnapshot['chatMessages'],
          fullReply,
          fullThinking,
          toolTurn,
          usage,
        })
      }
      // 创建记忆检查点（MC 论文核心：定期保存记忆状态快照用于稀疏检索）
      if (agentId && conversationId) {
        createMemoryCheckpoint({
          agentId,
          conversationId,
          turnIndex: toolTurn,
          topicDigest: (lastUserMsg?.content || '').slice(0, 100),
          memoryIds: [],
        }).catch((e) => logger.warn('记忆检查点创建失败', { agentId, error: (e as Error).message }))
      }
    }

    if (workflowsExecuted.length > 0) {
      const agentNames = [...new Set(workflowsExecuted.flatMap((w) => w.steps.map((s) => s.agentName)))]
      const tail = `\n\n📎 调度：${agentNames.join('、')}`
      yield { type: 'token', content: tail }
      fullReply += tail
    }

    // 执行闭环：流式结束后验证回复（不阻塞流式，验证为同步纯函数）
    const toolResultsForValidation = allToolCalls.map((tc) => ({
      name: tc.name,
      success: tc.success,
      output: tc.result,
    }))
    const validation = verifyReplyQuality(
      fullReply,
      lastUserMsg?.content || '',
      toolResultsForValidation
    )
    if (validation.severity === 'error') {
      // 严重问题：追加提示让用户知道（不撤回已输出内容）
      const notice = '\n\n---\n⚠️ 系统检测到此回复可能存在质量问题，已记录以便后续改进。'
      yield { type: 'token', content: notice }
      fullReply += notice
    }
    if (!validation.valid && validation.issues.length > 0) {
      logger.warn('流式回复验证失败', { agentId, issues: validation.issues })
    }

    // 先发 done，让前端立即收到完成信号（不被后续异步操作阻塞）
    // validation 字段：前端可选择展示（向后兼容，老前端不处理无影响）
    yield {
      type: 'done',
      usage,
      workflowsExecuted,
      thinking: fullThinking,
      truncated: lastChunkTruncated,
      validation: validation.valid ? undefined : { severity: validation.severity, issues: validation.issues },
    }

    recordTokenOptimizationRun({
      policyId: budgetPlan.policyId,
      policy: budgetPlan.policy,
      plan: tokenPlan,
      agentId,
      userId: options.userId,
      traceId: otTrace.traceId,
      inputActual: usage.inputTokens,
      outputActual: usage.outputTokens,
      fallbackUsed,
      qualityStatus: validation.valid ? 'PASS' : 'FAIL',
      taskTier: budgetPlan.taskTier,
      compressionProfile: budgetPlan.compressionProfile,
      promptCacheKey: budgetPlan.promptCacheKey,
      model,
    }).catch(() => {})

    schedulePostTurnLifecycle({
      agentId,
      agentName,
      agentType,
      conversationId,
      userMessage: lastUserMsg?.content,
      reply: fullReply,
      thinking: fullThinking,
      toolTurn,
      toolCalls: allToolCalls,
      messages,
      contextSources,
      retrievalEvidence,
      validation,
      runPostMessageHook: true,
    })
  } catch (e) {
    const error = e as Error
    const aborted = error.name === 'AbortError' || Boolean(options.signal?.aborted)
    await saveCheckpoint()
    if (aborted) {
      logger.info('流式对话已取消，检查点已保存', { agentId, conversationId, toolTurn })
      throw error
    }
    const info = classifyLlmError(error)
    logger.error('流式对话异常', {
      agentId,
      conversationId,
      error: error.message,
      category: info.category,
      retryable: info.retryable,
    })
    yield {
      type: 'error',
      error: error.message,
      retryable: info.retryable,
      retryAfter: info.retryAfterMs ? Math.ceil(info.retryAfterMs / 1000) : undefined,
    }
    yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }
  } finally {
    tracer.endAgentTrace(otTrace, fullReply || '', hitlPaused ? 'running' : 'completed').catch(() => {})
  }
}
