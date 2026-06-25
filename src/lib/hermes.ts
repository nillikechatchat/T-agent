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
import { streamChatCompletion, type StreamChunk } from '@/lib/llm'
import { executeWithRuntime, type RuntimeType, type RuntimeMessage, type RuntimeOptions } from '@/lib/runtime'
import { localRuntime } from '@/lib/local-runtime'
import { createNamedLogger } from '@/lib/logger'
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
import { buildKnowledgeContext } from '@/lib/knowledge'
import { FALLBACK_MODEL } from '@/lib/constants'
import { initAgentConfigFiles } from '@/lib/agent-config'
import { piEvolve, isPiAgent } from '@/lib/pi-evolution'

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
}

// 重新导出工作流类型（向后兼容）
export type { WorkflowExecutionResult }
export { parseWorkflowMentions, resolveWorkflow, executeWorkflow, formatWorkflowResult }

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

// 自动从回复中提取代码块并保存到工作空间
async function autoSaveArtifacts(agentId: string, reply: string): Promise<void> {
  try {
    const { writeFile, ensureWorkspace } = await import('@/lib/workspace')
    await ensureWorkspace(agentId)
    // 匹配 ```language\ncode``` 格式的代码块
    const codeBlockRegex = /```(\w+)\n([\s\S]*?)```/g
    let match: RegExpExecArray | null
    let savedCount = 0
    const timestamp = Date.now()
    while ((match = codeBlockRegex.exec(reply)) !== null) {
      const lang = match[1]
      const code = match[2]
      // 跳过 a2ui 和 chart 等特殊代码块
      if (lang === 'a2ui' || lang === 'chart') continue
      // 跳过过短的代码块（< 50 字符，可能是行内代码或示例）
      if (code.trim().length < 50) continue
      const ext = getLanguageExtension(lang)
      if (!ext) continue
      const filename = `output/snippet_${timestamp}_${savedCount}.${ext}`
      await writeFile(agentId, filename, code)
      savedCount++
    }
    if (savedCount > 0) {
      logger.info('工作空间自动保存代码产物', { agentId, savedCount })
    }
  } catch (e) {
    // 保存失败不阻塞对话
    logger.warn('工作空间自动保存失败', { agentId, error: (e as Error).message })
  }
}

// ====================================================
// Hermes 统一入口：对话消息处理
// ====================================================
export async function hermesChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: HermesOptions = {}
): Promise<{ reply: string; workflowsExecuted: WorkflowExecutionResult[]; inputTokens: number; outputTokens: number; totalTokens: number }> {
  const { model = FALLBACK_MODEL, temperature = 0.7, agentId, conversationId } = options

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

  // 1. 构建记忆上下文（使用新的 MemoryModule）
  let memoryContext = ''
  if (agentId && conversationId) {
    const lastUserContent = messages.filter((m) => m.role === 'user').slice(-1)[0]?.content || ''
    memoryContext = await localRuntime.memory.buildContext(agentId, lastUserContent.slice(0, 200))
  }

  // 2. 解析用户最后一条消息中的 @工作流 引用
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')
  const workflowsExecuted: WorkflowExecutionResult[] = []
  let workflowContext = ''

  if (lastUserMsg) {
    const mentions = parseWorkflowMentions(lastUserMsg.content)
    if (mentions.length > 0) {
      for (const mention of mentions) {
        const wf = await resolveWorkflow(mention)
        if (wf) {
          const wfInput = lastUserMsg.content.replace(/@[^\s@,，。.!！?？]{2,20}/g, '').trim() || '请开始处理'
          try {
            const result = await executeWorkflow(wf.id, wfInput)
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
      const { getAgentSkills, buildSkillsContext } = await import('@/lib/skills')
      const skills = await getAgentSkills(agentId)
      skillsContext = buildSkillsContext(skills)
    } catch {
      // 技能加载失败不阻塞对话
    }
  }
  let fullSystemPrompt = baseSystemPrompt + memoryContext + skillsContext + (workflowContext ? `\n\n## 工作流执行结果（基于此结果回答用户）${workflowContext}` : '')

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
      const { ensureWorkspace } = await import('@/lib/workspace')
      const wsPath = await ensureWorkspace(agentId)
      // 初始化智能体配置文件（人格/规则/能力等）
      await initAgentConfigFiles(agentId)
      fullSystemPrompt = `${fullSystemPrompt}\n\n## 当前工作空间\n路径：${wsPath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。\n配置文件：personality.md（人格）、rules.md（规则）、capabilities.md（能力）`
    } catch {
      // 工作空间初始化失败不阻塞对话
    }
  }

  // 4. 构建运行时消息
  const runtimeMessages: RuntimeMessage[] = [
    { role: 'system', content: fullSystemPrompt },
    ...messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
  ]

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
    maxTurns: 8,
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
  try {
    const result = await executeWithRuntime(runtimeType, runtimeMessages, runtimeOptions)
    reply = result.content
    inputTokens = result.inputTokens ?? 0
    outputTokens = result.outputTokens ?? 0
    totalTokens = result.totalTokens ?? 0
  } catch (e) {
    reply = `抱歉，运行时「${runtimeType}」调用出错：${(e as Error).message}`
    logger.error('运行时调用失败', { runtimeType, error: (e as Error).message })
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
    autoSaveArtifacts(agentId, reply).catch((e) =>
      logger.warn('工作空间自动保存失败', { agentId, error: (e as Error).message })
    )
  }

  // 10. pi-agent 自我进化（不阻塞回复）
  if (agentId && conversationId && lastUserMsg && reply) {
    piEvolveIfPi(agentId, lastUserMsg.content, reply).catch((e) =>
      logger.warn('Pi 进化失败', { agentId, error: (e as Error).message })
    )
  }

  return { reply, workflowsExecuted, inputTokens, outputTokens, totalTokens }
}

// ====================================================
// Hermes 流式入口：hermesChatStream
// 真流式输出，逐 token yield
// ====================================================
export async function* hermesChatStream(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: HermesOptions = {}
): AsyncGenerator<StreamChunk & { workflowsExecuted?: WorkflowExecutionResult[]; thinking?: string }> {
  const { model = FALLBACK_MODEL, temperature = 0.7, agentId, conversationId } = options

  // 1. 构建记忆上下文
  let memoryContext = ''
  if (agentId && conversationId) {
    const lastUserContent = messages.filter((m) => m.role === 'user').slice(-1)[0]?.content || ''
    memoryContext = await localRuntime.memory.buildContext(agentId, lastUserContent.slice(0, 200))
  }

  // 2. 解析 @工作流 引用
  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')
  const workflowsExecuted: WorkflowExecutionResult[] = []
  let workflowContext = ''

  if (lastUserMsg) {
    const mentions = parseWorkflowMentions(lastUserMsg.content)
    if (mentions.length > 0) {
      for (const mention of mentions) {
        const wf = await resolveWorkflow(mention)
        if (wf) {
          const wfInput = lastUserMsg.content.replace(/@[^\s@,，。.!！?？]{2,20}/g, '').trim() || '请开始处理'
          try {
            const result = await executeWorkflow(wf.id, wfInput)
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
  // 加载智能体关联的技能上下文（built-in 运行时也生效）
  let skillsContext = ''
  if (agentId) {
    try {
      const { getAgentSkills, buildSkillsContext } = await import('@/lib/skills')
      const skills = await getAgentSkills(agentId)
      skillsContext = buildSkillsContext(skills)
    } catch {
      // 技能加载失败不阻塞对话
    }
  }
  let fullSystemPrompt = baseSystemPrompt + memoryContext + skillsContext + (workflowContext ? `\n\n## 工作流执行结果（基于此结果回答用户）${workflowContext}` : '')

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
      const { ensureWorkspace } = await import('@/lib/workspace')
      const wsPath = await ensureWorkspace(agentId)
      // 初始化智能体配置文件（人格/规则/能力等）
      await initAgentConfigFiles(agentId)
      fullSystemPrompt = `${fullSystemPrompt}\n\n## 当前工作空间\n路径：${wsPath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。\n配置文件：personality.md（人格）、rules.md（规则）、capabilities.md（能力）`
    } catch {
      // 工作空间初始化失败不阻塞对话
    }
  }

  // 4. 构建 LLM 消息
  const runtimeMessages: RuntimeMessage[] = [
    { role: 'system', content: fullSystemPrompt },
    ...messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
  ]

  // 查询 agent 运行时
  let runtimeType: RuntimeType = 'built-in'
  if (agentId) {
    const agent = await db.agent.findUnique({ where: { id: agentId }, select: { runtime: true } })
    if (agent?.runtime) runtimeType = agent.runtime as RuntimeType
  }

  // 非 built-in 运行时：走 executeWithRuntime 后分段 yield
  if (runtimeType !== 'built-in') {
    let runtimeConfig: Record<string, unknown> = {}
    if (agentId) {
      const agent = await db.agent.findUnique({ where: { id: agentId }, select: { runtimeConfig: true } })
      try { runtimeConfig = JSON.parse(agent?.runtimeConfig || '{}') } catch {}
    }
    let modelConfig: RuntimeOptions['modelConfig'] | undefined
    try {
      const { getPlatformModelConfig } = await import('@/lib/llm')
      const cfg = await getPlatformModelConfig(model)
      if (cfg) {
        modelConfig = { model: cfg.model, baseUrl: cfg.baseUrl, apiKey: cfg.apiKey, provider: cfg.provider }
      }
    } catch {}

    const runtimeOptions: RuntimeOptions = {
      model, temperature, maxTurns: 8, systemPrompt: fullSystemPrompt,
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
      const result = await executeWithRuntime(runtimeType, runtimeMessages, runtimeOptions)
      let reply = result.content
      if (workflowsExecuted.length > 0) {
        const agentNames = [...new Set(workflowsExecuted.flatMap((w) => w.steps.map((s) => s.agentName)))]
        reply += `\n\n📎 调度：${agentNames.join('、')}`
      }
      const chunkSize = 40
      for (let i = 0; i < reply.length; i += chunkSize) {
        yield { type: 'token', content: reply.slice(i, i + chunkSize) }
      }
      // 自动将回复中的代码块保存到工作空间（不阻塞对话）
      if (agentId && reply) {
        autoSaveArtifacts(agentId, reply).catch((e) =>
          logger.warn('工作空间自动保存失败', { agentId, error: (e as Error).message })
        )
      }
      yield {
        type: 'done',
        usage: {
          inputTokens: result.inputTokens ?? 0,
          outputTokens: result.outputTokens ?? 0,
          totalTokens: result.totalTokens ?? 0,
        },
        workflowsExecuted,
      }
    } catch (e) {
      yield { type: 'error', error: `运行时「${runtimeType}」调用出错：${(e as Error).message}` }
    }
    return
  }

  // 5. built-in 运行时：真流式
  try {
    let fullReply = ''
    let fullThinking = ''
    let usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
    for await (const chunk of streamChatCompletion(runtimeMessages, { model, temperature })) {
      if (chunk.type === 'token' && chunk.content) {
        fullReply += chunk.content
        yield { type: 'token', content: chunk.content }
      } else if (chunk.type === 'thinking' && chunk.content) {
        // 透传思考链内容，前端 ThinkingBlock 流式渲染
        fullThinking += chunk.content
        yield { type: 'thinking', content: chunk.content }
      } else if (chunk.type === 'done' && chunk.usage) {
        usage = chunk.usage
      } else if (chunk.type === 'error') {
        yield { type: 'error', error: chunk.error }
        return
      }
    }

    if (workflowsExecuted.length > 0) {
      const agentNames = [...new Set(workflowsExecuted.flatMap((w) => w.steps.map((s) => s.agentName)))]
      const tail = `\n\n📎 调度：${agentNames.join('、')}`
      yield { type: 'token', content: tail }
      fullReply += tail
    }

    // 自动将回复中的代码块保存到工作空间（在 done 事件之前）
    if (agentId && fullReply) {
      await autoSaveArtifacts(agentId, fullReply)
    }

    yield { type: 'done', usage, workflowsExecuted, thinking: fullThinking }

    // 异步记忆提取
    if (agentId && conversationId && lastUserMsg) {
      scheduleMemoryExtraction(agentId, conversationId, lastUserMsg.content, fullReply)
    }
    // 异步任务提取
    if (agentId && conversationId && fullReply) {
      extractTasksFromReply(agentId, conversationId, fullReply).catch((e) =>
        logger.error('异步任务提取失败', { agentId, conversationId, error: (e as Error).message })
      )
    }

    // pi-agent 自我进化（异步，不阻塞）
    if (agentId && lastUserMsg && fullReply) {
      piEvolveIfPi(agentId, lastUserMsg.content, fullReply).catch((e) =>
        logger.warn('Pi 进化失败', { agentId, error: (e as Error).message })
      )
    }
  } catch (e) {
    yield { type: 'error', error: (e as Error).message }
  }
}
