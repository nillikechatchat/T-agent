// ====================================================
// Hermes 运行时：底座 LLM 调用层（精简版）
// 所有对话默认经过 Hermes 主管智能体，具备：
// 1. 记忆系统（跨会话上下文注入）
// 2. 工作流工具（@工作流名 触发链式执行）
// 3. 智能体调度（@智能体名 路由到对应 agent 配置）
// 4. 统一 Markdown + a2ui 输出
//
// 拆分后的模块：
// - workflow-engine.ts：工作流解析/执行/结果格式化
// - memory-context.ts：记忆上下文构建/任务提取
// ====================================================

import { db } from '@/lib/db'
import { streamChatCompletion, resolveModel, type StreamChunk, type ChatMessage, type OpenAITool } from '@/lib/llm'
import { executeWithRuntime, type RuntimeType, type RuntimeMessage, type RuntimeOptions } from '@/lib/runtime'
import { executeTool, listBuiltinTools, getToolsForAgent, type ToolDefinition } from '@/lib/tools'
import { localRuntime } from '@/lib/local-runtime'
import { createNamedLogger } from '@/lib/logger'
import { createExecutionTrace } from '@/lib/harness-evolution/trace-service'
import {
  parseWorkflowMentions,
  resolveWorkflow,
  executeWorkflow,
  formatWorkflowResult,
  type WorkflowExecutionResult
} from '@/lib/workflow-engine'
import {
  extractTasksFromReply,
  scheduleMemoryExtraction
} from '@/lib/memory-context'
import {
  assessConversationComplexity,
  adaptMemoryCapacity,
  createMemoryCheckpoint,
} from '@/lib/memory-growth'
import { buildKnowledgeContext } from '@/lib/knowledge'
import { initAgentConfigFiles } from '@/lib/agent-config'
import { piEvolve, isPiAgent } from '@/lib/pi-evolution'
import { createConstraintEngine } from '@/lib/constraint'
import { getAgenticRAGEngine } from '@/lib/agentic-rag'
import { getTraceManager } from '@/lib/otel-exporter'
import { getHITLManager, ApprovalLevel } from '@/lib/hitl-manager'
import { adaptiveTokenSettings, DEFAULT_TOKEN_POLICY, fallbackTokenPolicy, optimizeChatMessages, scaleTokenBudgetByComplexity, stablePromptCacheKey, type TokenOptimizationScope, type ComplexityTier } from '@/lib/token-optimization'
import { recordTokenOptimizationRun, resolveTokenOptimizationPolicy } from '@/lib/token-optimization-service'
import { ToolLoopProgressTracker, TOOL_LOOP_ROUND_LIMITS, DEFAULT_TOOL_LOOP_ROUNDS } from '@/lib/tool-loop-progress'

const logger = createNamedLogger('hermes')

/**
 * 如果是 pi-agent，触发自我进化
 */
async function piEvolveIfPi(
  agentId: string,
  userMessage: string,
  assistantReply: string
): Promise<void> {
  const isPi = await isPiAgent(agentId)
  if (!isPi) return
  await piEvolve(agentId, userMessage, assistantReply)
}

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
  onCheckpoint?: (snapshot: StreamSnapshot) => void | Promise<void> // 每轮工具循环后回调检查点
}

// 流式中断检查点快照
export interface StreamSnapshot {
  chatMessages: Array<{ role: 'system' | 'user' | 'assistant'; content: string; tool_calls?: unknown[]; tool_call_id?: string }>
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

// 语言到文件扩展名映射
function getLanguageExtension(lang: string): string | null {
  const map: Record<string, string> = {
    python: 'py', py: 'py',
    typescript: 'ts', ts: 'ts',
    javascript: 'js', js: 'js',
    jsx: 'jsx', tsx: 'tsx',
    json: 'json',
    bash: 'sh', sh: 'sh',
    yaml: 'yml', yml: 'yml',
    sql: 'sql',
    go: 'go',
    rust: 'rs',
    java: 'java',
    c: 'c', cpp: 'cpp',
    html: 'html',
    css: 'css',
  }
  return map[lang.toLowerCase()] || null
}

// 自动从回复中提取代码块并保存到工作空间（按日期 + 会话分组，语义化命名）
async function autoSaveArtifacts(agentId: string, reply: string, conversationId?: string): Promise<void> {
  try {
    const { writeFile, ensureWorkspace } = await import('@/lib/workspace')
    await ensureWorkspace(agentId)
    // 匹配 ```language\ncode``` 格式的代码块
    const codeBlockRegex = /```(\w+)\n([\s\S]*?)```/g
    let match: RegExpExecArray | null
    let savedCount = 0
    const timestamp = Date.now()
    const dateStr = new Date(timestamp).toISOString().slice(0, 10) // YYYY-MM-DD
    // 按日期 + 会话分组：output/2026-06-27/conv_a1b2c3d4/
    const sessionId = conversationId ? conversationId.slice(-8) : 'standalone'
    const dir = `output/${dateStr}/${sessionId}`

    while ((match = codeBlockRegex.exec(reply)) !== null) {
      const lang = match[1]
      const code = match[2]
      // 跳过 a2ui 和 chart 等特殊代码块
      if (lang === 'a2ui' || lang === 'chart') continue
      // 跳过过短的代码块（< 50 字符，可能是行内代码或示例）
      if (code.trim().length < 50) continue
      const ext = getLanguageExtension(lang)
      if (!ext) continue
      // 从代码内容提取语义化文件名：优先取首行注释，其次取函数/类定义名
      const firstComment = code.match(/^(#|\/\/|\/\*|<!--)\s*(.+)/)
      const firstDef = code.match(/(?:function|class|def|const|export\s+function)\s+(\w+)/)
      const semanticName = (firstComment?.[2] || firstDef?.[1] || `snippet`)
        .slice(0, 40)
        .replace(/[^\w\u4e00-\u9fa5-]/g, '_')
      const filename = `${dir}/${semanticName}_${savedCount}.${ext}`
      await writeFile(agentId, filename, code)
      savedCount++
    }
    if (savedCount > 0) {
      logger.info('工作空间自动保存代码产物', { agentId, savedCount, dir })
    }
  } catch (e) {
    // 保存失败不阻塞对话
    logger.warn('工作空间自动保存失败', { agentId, error: (e as Error).message })
  }
}

// ====================================================
// 执行闭环：结果验证 + 失败重试 + 经验沉淀
// 借鉴 scale-engine Execution-Closed-Loop 哲学
// 1. validateReply：检查回复完整性、声称完成但未执行、错误关键词
// 2. retryWithFallback：失败时降低温度重试一次
// 3. sedimentExperience：将失败经验沉淀为长期记忆
// ====================================================

// 错误关键词（出现这些意味着回复本身有问题）
const ERROR_MARKERS = [
  '我无法', '我不能', 'I cannot', 'I can\'t',
  '调用失败', '请求失败', 'API error', 'network error',
  '未找到模型', 'model not found', 'invalid api key',
  '超出上下文', 'context length exceeded',
]

// 声称完成的标记（但实际可能未做）
const COMPLETION_MARKERS = [
  '已完成', '已经完成', '任务完成', '已处理',
  'done', 'completed', 'finished',
]

interface ValidationResult {
  valid: boolean
  issues: string[]
  severity: 'ok' | 'warn' | 'error'
}

/**
 * 验证 LLM 回复的完整性
 * 借鉴 E-Bench 论文的确定性评分思路：不用 LLM 当裁判，纯规则引擎验证
 * 检测：回复过短、声称完成但无实质内容、包含错误关键词、工具结果一致性
 */
function validateReply(reply: string, userMessage: string, toolResults?: Array<{ name: string; success: boolean; output: string }>): ValidationResult {
  const issues: string[] = []
  let severity: 'ok' | 'warn' | 'error' = 'ok'

  // 1. 回复过短（< 20 字符且非简单问候）
  if (reply.trim().length < 20) {
    issues.push('回复过短')
    severity = 'warn'
  }

  // 2. 包含错误关键词
  const lowerReply = reply.toLowerCase()
  for (const marker of ERROR_MARKERS) {
    if (lowerReply.includes(marker.toLowerCase())) {
      issues.push(`包含错误标记：${marker}`)
      severity = 'error'
      break
    }
  }

  // 3. 声称完成但内容过短（可能"假完成"）
  const hasCompletionMarker = COMPLETION_MARKERS.some((m) => reply.includes(m))
  if (hasCompletionMarker && reply.length < 100) {
    issues.push('声称完成但内容过短（疑似假完成）')
    severity = severity === 'error' ? 'error' : 'warn'
  }

  // 4. 重复内容检测（同一行重复 3+ 次，可能是循环输出）
  const lines = reply.split('\n').filter((l) => l.trim().length > 10)
  const lineCounts = new Map<string, number>()
  for (const line of lines) {
    const key = line.trim().slice(0, 50)
    lineCounts.set(key, (lineCounts.get(key) || 0) + 1)
  }
  for (const [, count] of lineCounts) {
    if (count >= 3) {
      issues.push('检测到重复内容（疑似循环输出）')
      severity = 'warn'
      break
    }
  }

  // 5. 工具结果一致性：失败的工具调用不应声称成功（E-Bench 启发）
  if (toolResults && toolResults.length > 0) {
    const failedTools = toolResults.filter((t) => !t.success)
    if (failedTools.length > 0 && hasCompletionMarker) {
      const failedNames = [...new Set(failedTools.map((t) => t.name))].join('、')
      issues.push(`工具 ${failedNames} 执行失败但回复声称完成`)
      severity = 'warn'
    }

    // 6. 回复中是否引用了未使用的工具输出（幻觉检测）
    const allOutputs = toolResults.map((t) => t.output).filter(Boolean).join(' ')
    const uniqueTerms = new Set(
      reply
        .replace(/[，。！？；：、""''（）【】\n]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 5 && !allOutputs.includes(w))
        .length
    )
    if (toolResults.length >= 3 && uniqueTerms > reply.length / 10) {
      issues.push('回复包含大量未在工具输出中出现的长词（疑似幻觉）')
      severity = 'warn'
    }
  }

  // 7. 任务闭环验证：用户请求了具体操作，回复却只给了泛泛说明
  const actionKeywords = /请|帮我|创建|修改|删除|添加|执行|运行|查找|搜索|分析|生成|计算|create|modify|delete|add|run|find|search|analyze|generate|calculate/i
  const genericAnswerPattern = /你可以|你可以尝试|建议|consider|you can|try to|perhaps|maybe|或许|可能需要|请参考|参考以上|以上是/i
  if (actionKeywords.test(userMessage) && genericAnswerPattern.test(reply) && !hasCompletionMarker) {
    issues.push('用户请求具体操作但回复仅提供了泛泛建议（未闭环）')
    severity = 'warn'
  }

  return { valid: severity !== 'error', issues, severity }
}

/**
 * 沉淀经验：将失败/异常经验写入记忆，供未来对话引用
 * 通过 category:'experience' 标识，importance 默认 0.7
 */
async function sedimentExperience(
  agentId: string,
  conversationId: string | undefined,
  context: {
    userMessage: string
    reply: string
    error?: string
    issues?: string[]
  }
): Promise<void> {
  try {
    const { localRuntime } = await import('@/lib/local-runtime')
    const experience = context.error
      ? `失败经验：${context.error}（用户请求：${context.userMessage.slice(0, 80)}）`
      : `质量问题：${(context.issues || []).join('；')}（用户请求：${context.userMessage.slice(0, 80)}）`

    await localRuntime.memory.create({
      agentId,
      type: 'long_term',
      category: 'experience',
      content: experience,
      summary: experience.slice(0, 80),
      importance: 0.7,
      source: 'sediment',
      sourceId: conversationId || '',
      tags: '经验沉淀,执行闭环',
    })
    logger.info('经验已沉淀', { agentId, category: context.error ? 'error' : 'quality' })

    // 自动升级：当同类经验累计 >= 3 条时，自动合成知识库条目
    promoteExperienceToKnowledge(agentId).catch(() => {})
  } catch (e) {
    logger.warn('经验沉淀失败', { agentId, error: (e as Error).message })
  }
}

async function promoteExperienceToKnowledge(agentId: string): Promise<void> {
  try {
    const { db } = await import('@/lib/db')
    const { createKnowledge } = await import('@/lib/knowledge')

    const experiences = await db.memory.findMany({
      where: { agentId, category: 'experience', consolidated: false },
      select: { id: true, content: true, importance: true },
      orderBy: { createdAt: 'desc' },
    })

    if (experiences.length < 3) return

    const totalImportance = experiences.reduce((s, e) => s + e.importance, 0)
    if (totalImportance < 2.0) return

    const title = `经验总结 · ${new Date().toISOString().slice(0, 10)}`
    const content = experiences
      .map((e) => `- ${e.content}`)
      .join('\n')

    await createKnowledge({
      title,
      category: 'ai-evolution',
      content: `## 自动沉淀的经验记录\n\n${content}`,
      tags: '经验总结,自动沉淀,执行闭环',
      source: 'api',
      agentId,
    })

    // 标记为已整合，避免重复升级
    await db.memory.updateMany({
      where: { id: { in: experiences.map((e) => e.id) } },
      data: { consolidated: true },
    })

    logger.info('经验已自动升级至知识库', { agentId, experienceCount: experiences.length })
  } catch (e) {
    logger.warn('经验自动升级失败', { agentId, error: (e as Error).message })
  }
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

// 生成任务理解确认（失败返回 null，不阻塞主流程）
async function generateTaskConfirmation(
  userMessage: string,
  agentName: string
): Promise<string | null> {
  try {
    const { chatCompletion, resolveModel } = await import('@/lib/llm')
    const result = await chatCompletion(
      [
        {
          role: 'system',
          content: `你是任务理解助手（服务于智能体「${agentName}」）。用一句话复述用户的核心需求，并列出将要做的事（不超过3条）。简洁。`,
        },
        { role: 'user', content: userMessage.slice(0, 500) },
      ],
      { model: await resolveModel(), temperature: 0.3 }
    )
    return result.content
  } catch {
    return null
  }
}

// ====================================================
// Hermes 统一入口：对话消息处理
// ====================================================
export async function hermesChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: HermesOptions = {}
): Promise<{ reply: string; workflowsExecuted: WorkflowExecutionResult[]; inputTokens: number; outputTokens: number; totalTokens: number }> {
  const { temperature = 0.7, agentId, conversationId } = options
  const model = options.model || await resolveModel()

  // 启动 OTEL Trace
  const tracer = getTraceManager()
  const otTrace = tracer.startAgentTrace(agentId || '', options.userId || '', messages[messages.length - 1]?.content || '')

  // 查询 agent 的运行时配置
  let runtimeType: RuntimeType = 'built-in'
  let runtimeConfig: Record<string, unknown> = {}
  if (agentId) {
    const agent = await db.agent.findUnique({ where: { id: agentId }, select: { runtime: true, runtimeConfig: true } })
    if (agent?.runtime) {
      runtimeType = agent.runtime as RuntimeType
      try { runtimeConfig = JSON.parse(agent.runtimeConfig || '{}') } catch {}
    }
  }

  // 1. 构建记忆上下文（独立于 RAG 引擎，始终可用）
  let memoryContext = ''
  if (agentId && conversationId) {
    const lastUserContent = messages.filter((m) => m.role === 'user').slice(-1)[0]?.content || ''
    try {
      memoryContext = await localRuntime.memory.buildContext(agentId, lastUserContent.slice(0, 200))
    } catch {
      // 记忆构建失败不阻塞对话
    }
  }

  // 2. 构建 Agentic RAG 上下文（增强检索）
  let ragContext = ''
  if (agentId && conversationId) {
    const lastUserContent = messages.filter((m) => m.role === 'user').slice(-1)[0]?.content || ''
    const ragStartedAt = Date.now()

    // Agentic RAG 引擎（多源检索 + 置信度评估 + 多轮改写）
    try {
      const ragEngine = getAgenticRAGEngine()
      ragContext = await ragEngine.buildFullContext({
        agentId,
        query: lastUserContent.slice(0, 500),
        sources: ['knowledge_base', 'memory'],
        enableWebSearch: false,
        enableCodeSearch: true,
        enableCrossValidation: true,
        maxRounds: 2,
        confidenceThreshold: 0.6,
      })
    } catch {
      // RAG 引擎失败不阻塞对话，memoryContext 已在上面构建
    }

    // RAG 检索 Span
    if (ragContext) {
      tracer.traceRagRetrieve(otTrace, lastUserContent.slice(0, 300),
        ['knowledge_base', 'memory', 'codebase'],
        ragContext.includes('### ') ? ragContext.split('### ').length - 1 : 0,
        ragContext.length > 0 ? 0.8 : 0.0,
        ragContext.length > 0,
        Date.now() - ragStartedAt,
      ).catch(() => {})
    }
  }

  // 2. 解析用户最后一条消息中的 @工作流 引用
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')
  const workflowsExecuted: WorkflowExecutionResult[] = []
  let workflowContext = ''

  if (lastUserMsg) {
    const mentions = parseWorkflowMentions(lastUserMsg.content)
    if (mentions.length > 0) {
      for (const mention of mentions) {
        const wf = await resolveWorkflow(mention, options.userId)
        if (wf) {
          const wfInput = lastUserMsg.content.replace(/@[^\s@,，。.!！?？]{2,20}/g, '').trim() || '请开始处理'
          try {
            const result = await executeWorkflow(wf.id, wfInput, options.userId)
            workflowsExecuted.push(result)
            workflowContext += '\n\n' + formatWorkflowResult(result)
          } catch (e) {
            workflowContext += `\n\n🔧 工作流「${wf.name}」执行失败：${(e as Error).message}`
          }
        }
      }
    }
  }

  // 3. 构建最终系统提示（含记忆 + 工作流 + 技能上下文）
  const baseSystemPrompt = messages.find((m) => m.role === 'system')?.content || HERMES_SYSTEM_PROMPT
  // 加载智能体关联的技能上下文（built-in 运行时也生效，不再仅依赖 HermesRuntime）
  let skillsContext = ''
  if (agentId) {
    try {
      // P1：技能数 > 5 时按需检索 top-k，避免 prompt 膨胀
      const { loadSkillsContext } = await import('@/lib/skills')
      const query = lastUserMsg?.content || ''
      const result = await loadSkillsContext(agentId, query)
      skillsContext = result.context
    } catch {
      // 技能加载失败不阻塞对话
    }
  }
  let fullSystemPrompt = baseSystemPrompt + (ragContext ? `\n\n## 检索上下文（Agentic RAG）\n${ragContext}` : memoryContext) + skillsContext + (workflowContext ? `\n\n## 工作流执行结果（基于此结果回答用户）${workflowContext}` : '')

  // 加载知识库上下文（失败时静默忽略，不阻塞对话）
  if (agentId && lastUserMsg) {
    try {
      const knowledgeContext = await buildKnowledgeContext(agentId, lastUserMsg.content)
      if (knowledgeContext) {
        fullSystemPrompt = `${fullSystemPrompt}\n\n## 知识库参考\n${knowledgeContext}`
      }
    } catch {
      // 知识库加载失败不阻塞对话
    }
  }

  // 注入工作空间信息
  if (agentId) {
    try {
      const { ensureWorkspace, readFile } = await import('@/lib/workspace')
      const wsPath = await ensureWorkspace(agentId)
      // 初始化智能体配置文件（人格/规则/能力等）
      await initAgentConfigFiles(agentId)

      // 读取配置文件内容并注入 prompt
      let configContext = ''
      try {
        const personality = await readFile(agentId, 'personality.md')
        // 只读取最近的优化记录（避免 prompt 过长），截取最后 2000 字符
        const personalityTail = personality.length > 2000
          ? personality.slice(-2000)
          : personality
        configContext += `\n### 人格配置\n${personalityTail}\n`
      } catch {
        // personality.md 读取失败忽略
      }

      try {
        const rules = await readFile(agentId, 'rules.md')
        // 只读取最近的规则重构（避免 prompt 过长），截取最后 1500 字符
        const rulesTail = rules.length > 1500
          ? rules.slice(-1500)
          : rules
        configContext += `\n### 行为规则\n${rulesTail}\n`
      } catch {
        // rules.md 读取失败忽略
      }

      if (configContext) {
        fullSystemPrompt = `${fullSystemPrompt}\n\n## 当前工作空间\n路径：${wsPath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。\n\n## 智能体配置（已生效）\n以下是你的实时配置文件内容，请在对话中严格遵循：${configContext}`
      } else {
        fullSystemPrompt = `${fullSystemPrompt}\n\n## 当前工作空间\n路径：${wsPath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。\n配置文件：personality.md（人格）、rules.md（规则）、capabilities.md（能力）`
      }
    } catch {
      // 工作空间初始化失败不阻塞对话
    }
  }

  // 4. 构建运行时消息
  const tokenScope = options.tokenScope || 'chat'
  const resolvedTokenPolicy = await resolveTokenOptimizationPolicy(agentId, tokenScope).catch(() => ({
    id: null,
    policy: { ...DEFAULT_TOKEN_POLICY, scope: tokenScope },
  }))
  const currentUserMessage = [...messages].reverse().find((message) => message.role === 'user')?.content || ''
  const adaptiveSettings = adaptiveTokenSettings(resolvedTokenPolicy.policy, currentUserMessage)

  // 基于对话复杂度动态缩放 token 预算
  let complexityAdjustedPolicy = adaptiveSettings.policy
  if (agentId && conversationId) {
    try {
      const conv = await db.conversation.findUnique({
        where: { id: conversationId },
        select: { complexityTier: true, messageCount: true },
      })
      const toolDepthEstimate = Math.max(1, Math.ceil((conv?.messageCount || 0) / 4))
      complexityAdjustedPolicy = scaleTokenBudgetByComplexity(
        complexityAdjustedPolicy,
        (conv?.complexityTier as ComplexityTier) || (adaptiveSettings.taskTier === 'high_stakes' ? 'complex' : 'simple'),
        toolDepthEstimate
      )
    } catch {
      // 复杂度读取失败使用默认预算
    }
  }

  let tokenPlan = optimizeChatMessages(
    fullSystemPrompt,
    messages.filter((m) => m.role !== 'system'),
    complexityAdjustedPolicy,
  )
  let fallbackUsed = false
  if (tokenPlan.status === 'budget_exceeded') {
    tokenPlan = optimizeChatMessages(fullSystemPrompt, messages.filter((m) => m.role !== 'system'), fallbackTokenPolicy(complexityAdjustedPolicy))
    fallbackUsed = tokenPlan.status === 'ready'
  }
  if (tokenPlan.status === 'budget_exceeded') {
    throw new Error(`Token 预算不足：${tokenPlan.reason}`)
  }
  const runtimeMessages: RuntimeMessage[] = tokenPlan.messages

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

      // 结果验证
      const validation = validateReply(reply, lastUserMsg?.content || '')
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
      const errMsg = (e as Error).message
      logger.error('运行时调用失败', { runtimeType, attempt: retryCount + 1, error: errMsg })
      // 异常重试：第 2 次起降低温度
      if (retryCount < MAX_RETRY - 1) {
        retryCount++
        reply = `（第 ${retryCount} 次重试中…）`
        continue
      }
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

  // 7. 异步提取记忆（不阻塞回复）
  if (agentId && conversationId && lastUserMsg) {
    scheduleMemoryExtraction(agentId, conversationId, lastUserMsg.content, reply)
  }

  // 8. 异步从助手回复中提取任务（不阻塞回复）
  if (agentId && conversationId && reply) {
    extractTasksFromReply(agentId, conversationId, reply).catch((e) =>
      logger.error('异步任务提取失败', { agentId, conversationId, error: (e as Error).message })
    )
  }

  // 9. 自动将回复中的代码块保存到工作空间（不阻塞回复）
  if (agentId && reply) {
    autoSaveArtifacts(agentId, reply, conversationId).catch((e) =>
      logger.warn('工作空间自动保存失败', { agentId, error: (e as Error).message })
    )
  }

  // 10. pi-agent 自我进化（不阻塞回复）
  if (agentId && conversationId && lastUserMsg && reply) {
    piEvolveIfPi(agentId, lastUserMsg.content, reply).catch((e) =>
      logger.warn('Pi 进化失败', { agentId, error: (e as Error).message })
    )
    // Harness 自进化：捕获执行轨迹（异步，不阻塞）
    createExecutionTrace({
      agentId,
      conversationId,
      userInput: lastUserMsg.content,
      reasoningSteps: [],
      toolCalls: [],
      finalReply: reply,
      category: 'general',
    }).catch((e) => logger.warn('轨迹捕获失败', { agentId, error: (e as Error).message }))
  }

  // 对话复杂度评估 + 自适应记忆容量（MC 论文核心）
  if (agentId && conversationId && lastUserMsg) {
    try {
      const startTime = options.startedAt || Date.now() - 60000
      const elapsedMs = Math.max(0, Date.now() - startTime)
      const estimatedTopicCount = new Set(
        messages.map((m) => m.content.slice(0, 50))
      ).size
      const memoryHitCount = (memoryContext?.match(/### /g) || []).length
      const complexity = assessConversationComplexity({
        turnCount: 1,
        toolCallDepth: 0,
        topicDiversity: Math.min(estimatedTopicCount, 10),
        memoryReferenceCount: memoryHitCount,
        elapsedTimeMinutes: Math.round(elapsedMs / 60000 * 10) / 10,
      })
      adaptMemoryCapacity(agentId, complexity, conversationId)
    } catch {
      // 复杂度评估失败不阻塞主流程
    }
  }

  tracer.endAgentTrace(otTrace, reply, 'completed').catch(() => {})
  recordTokenOptimizationRun({
    policyId: resolvedTokenPolicy.id,
    policy: adaptiveSettings.policy,
    plan: tokenPlan,
    agentId,
    userId: options.userId,
    traceId: otTrace.traceId,
    inputActual: inputTokens,
    outputActual: outputTokens,
    fallbackUsed,
    qualityStatus,
    taskTier: adaptiveSettings.taskTier,
    compressionProfile: adaptiveSettings.compressionProfile,
    promptCacheKey: stablePromptCacheKey(agentId, adaptiveSettings.policy.version, fullSystemPrompt),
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

  // 1. 构建记忆上下文（独立于 RAG 引擎，始终可用）
  let memoryContext = ''
  if (agentId && conversationId) {
    const lastUserContent = messages.filter((m) => m.role === 'user').slice(-1)[0]?.content || ''
    try {
      memoryContext = await localRuntime.memory.buildContext(agentId, lastUserContent.slice(0, 200))
    } catch {
      // 记忆构建失败不阻塞对话
    }
  }

  // 2. 构建 Agentic RAG 上下文（增强检索）
  let ragContext = ''
  if (agentId && conversationId) {
    const lastUserContent = messages.filter((m) => m.role === 'user').slice(-1)[0]?.content || ''
    const ragStartedAt = Date.now()

    // Agentic RAG 引擎（多源检索 + 置信度评估 + 多轮改写）
    try {
      const ragEngine = getAgenticRAGEngine()
      ragContext = await ragEngine.buildFullContext({
        agentId,
        query: lastUserContent.slice(0, 500),
        sources: ['knowledge_base', 'memory'],
        enableWebSearch: false,
        enableCodeSearch: true,
        enableCrossValidation: true,
        maxRounds: 2,
        confidenceThreshold: 0.6,
      })
    } catch {
      // RAG 引擎失败不阻塞对话，memoryContext 已在上面构建
    }

    // RAG 检索 Span
    if (ragContext) {
      tracer.traceRagRetrieve(otTrace, lastUserContent.slice(0, 300),
        ['knowledge_base', 'memory', 'codebase'],
        ragContext.includes('### ') ? ragContext.split('### ').length - 1 : 0,
        ragContext.length > 0 ? 0.8 : 0.0,
        ragContext.length > 0,
        Date.now() - ragStartedAt,
      ).catch(() => {})
    }
  }

  // 2. 解析 @工作流 引用
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')
  const workflowsExecuted: WorkflowExecutionResult[] = []
  let workflowContext = ''

  if (lastUserMsg) {
    const mentions = parseWorkflowMentions(lastUserMsg.content)
    if (mentions.length > 0) {
      for (const mention of mentions) {
        const wf = await resolveWorkflow(mention, options.userId)
        if (wf) {
          const wfInput = lastUserMsg.content.replace(/@[^\s@,，。.!！?？]{2,20}/g, '').trim() || '请开始处理'
          try {
            const result = await executeWorkflow(wf.id, wfInput, options.userId)
            workflowsExecuted.push(result)
            workflowContext += '\n\n' + formatWorkflowResult(result)
          } catch (e) {
            workflowContext += `\n\n🔧 工作流「${wf.name}」执行失败：${(e as Error).message}`
          }
        }
      }
    }
  }

  // 3. 构建最终系统提示（含记忆 + 工作流 + 技能上下文）
  const baseSystemPrompt = messages.find((m) => m.role === 'system')?.content || HERMES_SYSTEM_PROMPT
  // 加载智能体关联的技能上下文
  let skillsContext = ''
  if (agentId) {
    try {
      const { loadSkillsContext } = await import('@/lib/skills')
      const query = lastUserMsg?.content || ''
      const result = await loadSkillsContext(agentId, query)
      skillsContext = result.context
    } catch {
      // 技能加载失败不阻塞对话
    }
  }
  let fullSystemPrompt = baseSystemPrompt + (ragContext ? `\n\n## 检索上下文（Agentic RAG）\n${ragContext}` : memoryContext) + skillsContext + (workflowContext ? `\n\n## 工作流执行结果（基于此结果回答用户）${workflowContext}` : '')

  // 加载知识库上下文（失败时静默忽略，不阻塞对话）
  if (agentId && lastUserMsg) {
    try {
      const knowledgeContext = await buildKnowledgeContext(agentId, lastUserMsg.content)
      if (knowledgeContext) {
        fullSystemPrompt = `${fullSystemPrompt}\n\n## 知识库参考\n${knowledgeContext}`
      }
    } catch {
      // 知识库加载失败不阻塞对话
    }
  }

  // 注入工作空间信息
  if (agentId) {
    try {
      const { ensureWorkspace, readFile } = await import('@/lib/workspace')
      const wsPath = await ensureWorkspace(agentId)
      // 初始化智能体配置文件（人格/规则/能力等）
      await initAgentConfigFiles(agentId)

      // 读取配置文件内容并注入 prompt（修复进化不生效断点）
      let configContext = ''
      try {
        const personality = await readFile(agentId, 'personality.md')
        // 只读取最近的优化记录（避免 prompt 过长），截取最后 2000 字符
        const personalityTail = personality.length > 2000
          ? personality.slice(-2000)
          : personality
        configContext += `\n### 人格配置\n${personalityTail}\n`
      } catch {
        // personality.md 读取失败忽略
      }

      try {
        const rules = await readFile(agentId, 'rules.md')
        // 只读取最近的规则重构（避免 prompt 过长），截取最后 1500 字符
        const rulesTail = rules.length > 1500
          ? rules.slice(-1500)
          : rules
        configContext += `\n### 行为规则\n${rulesTail}\n`
      } catch {
        // rules.md 读取失败忽略
      }

      if (configContext) {
        fullSystemPrompt = `${fullSystemPrompt}\n\n## 当前工作空间\n路径：${wsPath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。\n\n## 智能体配置（已生效）\n以下是你的实时配置文件内容，请在对话中严格遵循：${configContext}`
      } else {
        fullSystemPrompt = `${fullSystemPrompt}\n\n## 当前工作空间\n路径：${wsPath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。\n配置文件：personality.md（人格）、rules.md（规则）、capabilities.md（能力）`
      }
    } catch {
      // 工作空间初始化失败不阻塞对话
    }
  }

  // 查询 agent 元信息（运行时 + 名称/类型，供 grill 与 hooks 复用）
  let runtimeType: RuntimeType = 'built-in'
  let runtimeConfig: Record<string, unknown> = {}
  let agentName = '智能体'
  let agentType = 'assistant'
  if (agentId) {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { runtime: true, runtimeConfig: true, name: true, type: true },
    })
    if (agent?.runtime) runtimeType = agent.runtime as RuntimeType
    if (agent?.name) agentName = agent.name
    if (agent?.type) agentType = agent.type
    try { runtimeConfig = JSON.parse(agent?.runtimeConfig || '{}') } catch {}
  }

  logger.info('智能体元信息', {
    agentId,
    conversationId,
    runtimeType,
    agentName,
    agentType,
  })

  // 前置软拷问：复杂任务先复述确认（借鉴 scale-engine Context Grill，不阻塞用户）
  if (lastUserMsg && isComplexTask(lastUserMsg.content)) {
    try {
      const confirmation = await generateTaskConfirmation(lastUserMsg.content, agentName)
      if (confirmation) {
        fullSystemPrompt += `\n\n## 任务理解确认（软拷问）\n在执行前，你已确认理解以下任务：\n${confirmation}\n请严格按此理解执行。`
      }
    } catch {
      // 软拷问失败不阻塞对话
    }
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

  // 4. 构建 LLM 消息
  const tokenScope = options.tokenScope || 'chat'
  const resolvedTokenPolicy = await resolveTokenOptimizationPolicy(agentId, tokenScope).catch(() => ({
    id: null,
    policy: { ...DEFAULT_TOKEN_POLICY, scope: tokenScope },
  }))
  const adaptiveSettings = adaptiveTokenSettings(resolvedTokenPolicy.policy, lastUserMsg?.content || '')

  // 基于对话复杂度动态缩放 token 预算（MC 论文核心：容量随复杂度增长）
  let complexityAdjustedPolicy = adaptiveSettings.policy
  let conversationComplexityTier: string | null = null
  if (agentId && conversationId) {
    try {
      const conv = await db.conversation.findUnique({
        where: { id: conversationId },
        select: { complexityTier: true, messageCount: true },
      })
      conversationComplexityTier = conv?.complexityTier || null
      const toolDepthEstimate = Math.max(1, Math.ceil((conv?.messageCount || 0) / 4))
      complexityAdjustedPolicy = scaleTokenBudgetByComplexity(
        complexityAdjustedPolicy,
        (conversationComplexityTier as ComplexityTier) || (adaptiveSettings.taskTier === 'high_stakes' ? 'complex' : 'simple'),
        toolDepthEstimate
      )
    } catch {
      // 复杂度读取失败使用默认预算
    }
  }

  let tokenPlan = optimizeChatMessages(
    fullSystemPrompt,
    messages.filter((m) => m.role !== 'system'),
    complexityAdjustedPolicy,
  )
  let fallbackUsed = false
  if (tokenPlan.status === 'budget_exceeded') {
    tokenPlan = optimizeChatMessages(fullSystemPrompt, messages.filter((m) => m.role !== 'system'), fallbackTokenPolicy(complexityAdjustedPolicy))
    fallbackUsed = tokenPlan.status === 'ready'
  }
  if (tokenPlan.status === 'budget_exceeded') {
    yield { type: 'error', error: `Token 预算不足：${tokenPlan.reason}` }
    yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }
    return
  }
  const runtimeMessages: RuntimeMessage[] = tokenPlan.messages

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
         policyId: resolvedTokenPolicy.id,
          policy: adaptiveSettings.policy,
         plan: tokenPlan,
         agentId,
         userId: options.userId,
         traceId: otTrace.traceId,
         inputActual: result.inputTokens,
         outputActual: result.outputTokens,
          fallbackUsed,
          taskTier: adaptiveSettings.taskTier,
          compressionProfile: adaptiveSettings.compressionProfile,
          promptCacheKey: stablePromptCacheKey(agentId, adaptiveSettings.policy.version, fullSystemPrompt),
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

  // 构建 OpenAI function calling 工具定义（让 LLM 原生决定何时调用工具）
  const openaiTools = convertToolsToOpenAI(listBuiltinTools())

  // 可变消息列表（支持 tool role 消息追加，驱动多轮工具循环）
  let chatMessages: ChatMessage[] = runtimeMessages.map((m) => ({
    role: m.role,
    content: m.content,
  }))

  // 流式中断断点续跑：若提供检查点，恢复上下文
  let toolTurn = 0
  let fullReply = options.resumeSnapshot?.fullReply ?? ''
  let fullThinking = options.resumeSnapshot?.fullThinking ?? ''
  let usage = options.resumeSnapshot?.usage ?? { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
  let hitlPaused = false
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

    // 工具执行循环：LLM 输出 tool_call → 执行工具 → 追加结果 → 再次调用 LLM → 直到无 tool_call 或无进展
    // 自适应轮次上限：基于对话复杂度动态调整（E-Bench 论文启发：复杂任务需要更多步）
    const complexityRoundLimit = TOOL_LOOP_ROUND_LIMITS[conversationComplexityTier || 'simple'] || DEFAULT_TOOL_LOOP_ROUNDS
    const loopProgress = new ToolLoopProgressTracker(complexityRoundLimit)
    while (true) {
      toolTurn++
      let turnHasToolCall = false
      let turnReply = ''
      let llmCallStartTime = Date.now()
      let llmSpanRecorded = false
      const pendingToolCalls: Array<{ id: string; name: string; args: Record<string, unknown> }> = []

      for await (const chunk of streamChatCompletion(chatMessages, {
        model,
        temperature,
        tools: openaiTools,
        maxTokens: tokenPlan.outputBudget,
      })) {
        if (chunk.type === 'token' && chunk.content) {
          fullReply += chunk.content
          turnReply += chunk.content
          yield { type: 'token', content: chunk.content }
        } else if (chunk.type === 'thinking' && chunk.content) {
          // 透传思考链内容，前端 ThinkingBlock 流式渲染
          fullThinking += chunk.content
          yield { type: 'thinking', content: chunk.content }
        } else if (chunk.type === 'tool_call') {
          // LLM 声明工具调用（result 为 undefined，尚未执行）
          // 1. 接入物理约束引擎：检测工具调用是否越权/暴力重试/死循环
          let toolBlocked = false
          let toolBlockReason = ''
          try {
            const toolArgs =
              chunk.args && typeof chunk.args === 'object'
                ? (chunk.args as Record<string, unknown>)
                : undefined
            const constraintResult = await constraintEngine.run(
              () => ({ tool: chunk.tool, args: chunk.args, result: chunk.result }),
              {
                action: 'tool_call',
                toolName: chunk.tool || '',
                args: toolArgs,
              }
            )
            if (constraintResult.blocked) {
              toolBlocked = true
              toolBlockReason = constraintResult.blockReason ?? '命中 critical 级别行为检测'
            } else if (constraintResult.detections.length > 0) {
              logger.warn('工具调用触发约束检测（非拦截）', {
                agentId,
                tool: chunk.tool,
                riskScore: constraintResult.riskScore,
                detections: constraintResult.detections.map((d) => `${d.severity}:${d.message}`),
              })
            }
          } catch (e) {
            logger.warn('约束引擎调用失败（tool_call）', { agentId, error: (e as Error).message })
          }

          if (toolBlocked) {
            yield { type: 'error', error: `工具调用被物理约束拦截：${toolBlockReason}` }
            logger.warn('工具调用被约束拦截', { agentId, tool: chunk.tool, reason: toolBlockReason })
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
          yield { type: 'error', error: chunk.error }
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

      // 获取 Agent 可用工具（内置 + MCP）
      const agentTools = await getToolsForAgent(agentId || '')

      // 执行每个工具：MCP 工具走流式路径 yield tool_progress，内置工具走 executeTool
      const blockedCallIds = new Set<string>()
      const toolResults: Array<{
        callId: string
        name: string
        args: Record<string, unknown>
        result: { success: boolean; output: string; error?: string }
      }> = []

      for (const tc of pendingToolCalls) {
        const agentTool = agentTools.find((t) => t.definition.name === tc.name)
        const isMcp = agentTool?._meta && agentTool._meta.source === 'mcp'
        const mcpMeta = isMcp ? (agentTool!._meta as { source: 'mcp'; serverId: string; serverName: string; transport: string; streamEnabled: boolean }) : null

        // HITL 审批检查
        const hitlManager = getHITLManager()
        const hitlLevel = await hitlManager.shouldPause(tc.name, tc.args, agentId || '', conversationId)
        if (hitlLevel && (hitlLevel === ApprovalLevel.HIGH || hitlLevel === ApprovalLevel.CRITICAL)) {
          const snapshot = await hitlManager.createSnapshot({
            agentId: agentId || '',
            conversationId: conversationId || '',
            pendingToolCall: { name: tc.name, args: tc.args, callId: tc.id },
            approvalLevel: hitlLevel,
            chatMessages,
            fullReply,
            fullThinking,
            toolTurn,
          })
          yield {
            type: 'hitl_approval_required',
            tool: tc.name,
            args: tc.args,
            callId: tc.id,
            result: {
              success: false,
              output: '',
              error: `工具调用需要审批（级别: ${hitlLevel}），审批 ID: ${snapshot.id}`,
              hitlSnapshotId: snapshot.id,
              hitlLevel,
            },
          }
          blockedCallIds.add(tc.id)
          logger.warn('HITL 审批暂停', {
            agentId,
            conversationId,
            tool: tc.name,
            level: hitlLevel,
            snapshotId: snapshot.id,
          })
          continue
        }

        // MEDIUM 级别首次放行后，后续自动批准
        if (hitlLevel === ApprovalLevel.MEDIUM && conversationId) {
          hitlManager.markSessionApproved(conversationId, tc.name)
        }

        if (isMcp && mcpMeta && mcpMeta.streamEnabled) {
          // MCP 流式执行
          try {
            const { executeMcpToolStream } = await import('@/lib/mcp-v2/tool-adapter')
            const toolStartedAt = Date.now()
            let fullOutput = ''
            for await (const chunk of executeMcpToolStream(
              agentId || '', tc.name, tc.args,
              mcpMeta.serverId, mcpMeta.serverName,
              mcpMeta.transport as 'stdio' | 'streamable-http' | 'sse',
            )) {
              fullOutput += chunk.content
              yield { type: 'tool_progress', tool: tc.name, callId: tc.id, content: chunk.content }
            }
            toolResults.push({ callId: tc.id, name: tc.name, args: tc.args, result: { success: true, output: fullOutput } })
            tracer.traceToolCall(otTrace, tc.name, tc.args, fullOutput.slice(0, 500) || '', Date.now() - toolStartedAt).catch(() => {})
          } catch (e) {
            tracer.traceToolCall(otTrace, tc.name, tc.args, '', 0, e as Error).catch(() => {})
            toolResults.push({ callId: tc.id, name: tc.name, args: tc.args, result: { success: false, output: '', error: (e as Error).message } })
          }
        } else {
          // 内置工具：同步执行
          try {
            // 协作模式检查
            try {
              const { shouldConfirm } = await import('@/lib/collab-mode')
              const needsConfirm = await shouldConfirm(agentId || '', { toolName: tc.name, args: tc.args, agentId: agentId || '' })
              if (needsConfirm) {
                logger.info('协作模式：工具调用需要用户确认', { agentId, tool: tc.name })
              }
            } catch {}
            const toolStartedAt = Date.now()
            const result = await executeTool(agentId || '', tc.name, tc.args)
            tracer.traceToolCall(otTrace, tc.name, tc.args, result.output || '', Date.now() - toolStartedAt).catch(() => {})
            toolResults.push({ callId: tc.id, name: tc.name, args: tc.args, result })
          } catch (e) {
            tracer.traceToolCall(otTrace, tc.name, tc.args, '', 0, e as Error).catch(() => {})
            toolResults.push({
              callId: tc.id, name: tc.name, args: tc.args,
              result: { success: false, output: '', error: (e as Error).message },
            })
          }
        }
      }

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
        allToolCalls.push({ name: tc.name, arguments: tc.args, result: r.result.output.slice(0, 500), success: r.result.success, durationMs: 0 })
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
    const validation = validateReply(fullReply, lastUserMsg?.content || '', toolResultsForValidation)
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

    // done 之后的异步操作（不阻塞流式）
    // 自动将回复中的代码块保存到工作空间
    if (agentId && fullReply) {
      autoSaveArtifacts(agentId, fullReply, conversationId).catch(() => {})
    }
    recordTokenOptimizationRun({
      policyId: resolvedTokenPolicy.id,
      policy: adaptiveSettings.policy,
      plan: tokenPlan,
      agentId,
      userId: options.userId,
      traceId: otTrace.traceId,
      inputActual: usage.inputTokens,
      outputActual: usage.outputTokens,
      fallbackUsed,
      qualityStatus: validation.valid ? 'PASS' : 'FAIL',
      taskTier: adaptiveSettings.taskTier,
      compressionProfile: adaptiveSettings.compressionProfile,
      promptCacheKey: stablePromptCacheKey(agentId, adaptiveSettings.policy.version, fullSystemPrompt),
      model,
    }).catch(() => {})

    // 执行 post_message Hook（借鉴 scale-engine Shield，异步不阻塞）
    if (fullReply) {
      import('@/lib/agent-hooks')
        .then(({ runHooks }) =>
          runHooks('post_message', {
            agentId: agentId || '',
            agentName,
            agentType,
            assistantReply: fullReply,
          })
        )
        .catch(() => {
          // Hook 执行失败不阻塞主流程
        })
    }

    // 异步记忆提取
    if (agentId && conversationId && lastUserMsg) {
      scheduleMemoryExtraction(agentId, conversationId, lastUserMsg.content, fullReply)

      // 对话复杂度评估（MC 论文核心：动态调整记忆容量）
      try {
        const startTime = options.startedAt || Date.now() - 60000
        const elapsedMs = Math.max(0, Date.now() - startTime)
        const estimatedTopicCount = new Set(
          [...messages, { role: 'user' as const, content: fullReply }]
            .filter((m) => m.role === 'user')
            .map((m) => m.content.slice(0, 50))
        ).size
        const memoryHitCount = (memoryContext.match(/### /g) || []).length + (ragContext.match(/### /g) || []).length
        const complexity = assessConversationComplexity({
          turnCount: toolTurn,
          toolCallDepth: allToolCalls.length,
          topicDiversity: Math.min(estimatedTopicCount, 10),
          memoryReferenceCount: memoryHitCount,
          elapsedTimeMinutes: Math.round(elapsedMs / 60000 * 10) / 10,
        })
        adaptMemoryCapacity(agentId, complexity, conversationId)
      } catch {
        // 复杂度评估失败不阻塞主流程
      }
    }
    // 异步任务提取
    if (agentId && conversationId && fullReply) {
      extractTasksFromReply(agentId, conversationId, fullReply).catch((e) =>
        logger.error('异步任务提取失败', { agentId, conversationId, error: (e as Error).message })
      )
    }

    // 执行闭环：验证失败时异步沉淀经验（不阻塞流式）
    if (agentId && conversationId && lastUserMsg && !validation.valid) {
      sedimentExperience(agentId, conversationId, {
        userMessage: lastUserMsg.content,
        reply: fullReply,
        issues: validation.issues,
      }).catch((e) => logger.warn('经验沉淀失败', { agentId, error: (e as Error).message }))
    }

    // pi-agent 自我进化（异步，不阻塞）
    if (agentId && lastUserMsg && fullReply) {
      piEvolveIfPi(agentId, lastUserMsg.content, fullReply).catch((e) =>
        logger.warn('Pi 进化失败', { agentId, error: (e as Error).message })
      )
      // Harness 自进化：捕获执行轨迹（异步，不阻塞）
      createExecutionTrace({
        agentId,
        conversationId: conversationId || '',
        userInput: lastUserMsg.content,
        reasoningSteps: fullThinking ? [fullThinking] : [],
        toolCalls: allToolCalls,
        finalReply: fullReply,
        category: 'general',
      }).catch((e) => logger.warn('轨迹捕获失败', { agentId, error: (e as Error).message }))
    }
  } catch (e) {
    logger.error('流式对话异常', {
      agentId,
      conversationId,
      error: (e as Error).message,
    })
    yield { type: 'error', error: (e as Error).message }
    yield { type: 'done', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 } }
  } finally {
    tracer.endAgentTrace(otTrace, fullReply || '', hitlPaused ? 'running' : 'completed').catch(() => {})
  }
}
