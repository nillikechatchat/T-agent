// ====================================================
// Post-Turn Pipeline：回合后置确定性评估与异步生命周期管道
// 1. MoonBit 确定性回复质量验证（Output Verifier）
// 2. 代码产物自动语义化归档（Workspace Artifacts）
// 3. 失败经验沉淀与知识库晋升（Experience Sedimentation）
// 4. 记忆抽取、任务提取、自适应记忆容量、Pi/Harness 进化
// ====================================================

import { createNamedLogger } from '@/lib/logger'
import {
  verifyReplyWithMoonBit,
  type MoonBitReplyVerification,
} from '@/lib/constraint/moonbit-runtime'
import { evaluateTurnHarness } from '@/lib/engineering-harness'
import { extractTasksFromReply, scheduleMemoryExtraction } from '@/lib/memory-context'
import { assessConversationComplexity, adaptMemoryCapacity } from '@/lib/memory-growth'
import { createExecutionTrace } from '@/lib/harness-evolution/trace-service'
import { isPiAgent, piEvolve } from '@/lib/pi-evolution'
import type { CompiledContextSource } from '@/lib/execution/context-compiler'
import type { MemoryEvidence } from '@/lib/memory-learning'

const logger = createNamedLogger('post-turn-pipeline')

export type ReplyValidationResult = MoonBitReplyVerification

export function verifyReplyQuality(
  reply: string,
  userMessage: string,
  toolResults?: Array<{ name: string; success: boolean; output: string }>
): ReplyValidationResult {
  return verifyReplyWithMoonBit(reply, userMessage, toolResults)
}

function getLanguageExtension(lang: string): string | null {
  const map: Record<string, string> = {
    python: 'py',
    py: 'py',
    typescript: 'ts',
    ts: 'ts',
    javascript: 'js',
    js: 'js',
    jsx: 'jsx',
    tsx: 'tsx',
    json: 'json',
    bash: 'sh',
    sh: 'sh',
    yaml: 'yml',
    yml: 'yml',
    sql: 'sql',
    go: 'go',
    rust: 'rs',
    java: 'java',
    c: 'c',
    cpp: 'cpp',
    html: 'html',
    css: 'css',
  }
  return map[lang.toLowerCase()] || null
}

export async function autoSaveArtifacts(
  agentId: string,
  reply: string,
  conversationId?: string
): Promise<void> {
  try {
    const { writeFile, ensureWorkspace } = await import('@/lib/workspace')
    await ensureWorkspace(agentId)
    const codeBlockRegex = /```(\w+)\n([\s\S]*?)```/g
    let match: RegExpExecArray | null
    let savedCount = 0
    const dateStr = new Date().toISOString().slice(0, 10)
    const sessionId = conversationId ? conversationId.slice(-8) : 'standalone'
    const dir = `output/${dateStr}/${sessionId}`

    while ((match = codeBlockRegex.exec(reply)) !== null) {
      const lang = match[1]
      const code = match[2]
      if (lang === 'a2ui' || lang === 'chart') continue
      if (code.trim().length < 50) continue
      const ext = getLanguageExtension(lang)
      if (!ext) continue
      const firstComment = code.match(/^(#|\/\/|\/\*|<!--)\s*(.+)/)
      const firstDef = code.match(/(?:function|class|def|const|export\s+function)\s+(\w+)/)
      const semanticName = (firstComment?.[2] || firstDef?.[1] || 'snippet')
        .slice(0, 40)
        .replace(/[^\w\u4e00-\u9fa5-]/g, '_')
      const filename = `${dir}/${semanticName}_${savedCount}.${ext}`
      await writeFile(agentId, filename, code)
      savedCount++
    }
    if (savedCount > 0) {
      logger.info('工作空间自动保存代码产物', { agentId, savedCount, dir })
    }
  } catch (error) {
    logger.warn('工作空间自动保存失败', { agentId, error: (error as Error).message })
  }
}

export async function promoteExperienceToKnowledge(agentId: string): Promise<void> {
  try {
    const { db } = await import('@/lib/db')
    const { createKnowledge } = await import('@/lib/knowledge')

    const experiences = await db.memory.findMany({
      where: { agentId, category: 'experience', consolidated: false },
      select: { id: true, content: true, importance: true },
      orderBy: { createdAt: 'desc' },
    })

    if (experiences.length < 3) return

    const totalImportance = experiences.reduce((sum, item) => sum + item.importance, 0)
    if (totalImportance < 2.0) return

    const summaryLines = experiences
      .slice(0, 10)
      .map((item, idx) => `${idx + 1}. ${item.content}`)
    const content = `## 执行经验汇总（自动沉淀）\n\n以下经验从历史对话异常与质量检查中自动提取：\n\n${summaryLines.join('\n')}\n\n> 生成时间：${new Date().toISOString()}`

    await createKnowledge({
      title: `执行经验汇总 (${new Date().toISOString().slice(0, 10)})`,
      description: `从 ${experiences.length} 条执行异常/质量经验中自动提炼`,
      category: 'ai-evolution',
      tags: '经验沉淀,自动晋升,执行闭环',
      content,
      source: 'auto-promote',
      agentId,
    })

    await db.memory.updateMany({
      where: { id: { in: experiences.slice(0, 10).map((item) => item.id) } },
      data: { consolidated: true },
    })

    logger.info('经验已自动晋升为知识库条目', { agentId, count: experiences.length })
  } catch (error) {
    logger.warn('经验晋升知识库失败', { agentId, error: (error as Error).message })
  }
}

export async function sedimentExperience(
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

    promoteExperienceToKnowledge(agentId).catch(() => {})
  } catch (error) {
    logger.warn('经验沉淀失败', { agentId, error: (error as Error).message })
  }
}

async function piEvolveIfPi(
  agentId: string,
  userMessage: string,
  assistantReply: string
): Promise<void> {
  const isPi = await isPiAgent(agentId)
  if (!isPi) return
  await piEvolve(agentId, userMessage, assistantReply)
}

export interface PostTurnLifecycleOptions {
  agentId?: string
  agentName?: string
  agentType?: string
  conversationId?: string
  userMessage?: string
  reply: string
  thinking?: string
  toolTurn?: number
  toolCalls?: Array<{
    name: string
    arguments: Record<string, unknown>
    result: string
    success: boolean
    durationMs: number
  }>
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  contextSources: CompiledContextSource[]
  retrievalEvidence?: MemoryEvidence[]
  validation?: ReplyValidationResult
  runPostMessageHook?: boolean
}

export function schedulePostTurnLifecycle(options: PostTurnLifecycleOptions): void {
  const {
    agentId,
    agentName = '智能体',
    agentType = 'assistant',
    conversationId,
    userMessage,
    reply,
    thinking = '',
    toolTurn = 1,
    toolCalls = [],
    messages,
    contextSources,
    retrievalEvidence = [],
    validation,
    runPostMessageHook = false,
  } = options

  if (agentId && reply) {
    autoSaveArtifacts(agentId, reply, conversationId).catch(() => {})
  }

  if (runPostMessageHook && reply) {
    import('@/lib/agent-hooks')
      .then(({ runHooks }) =>
        runHooks('post_message', {
          agentId: agentId || '',
          agentName,
          agentType,
          assistantReply: reply,
        })
      )
      .catch(() => {})
  }

  if (agentId && conversationId && userMessage) {
    scheduleMemoryExtraction(agentId, conversationId, userMessage, reply)
    try {
      const estimatedTopicCount = new Set(
        [...messages, { role: 'user' as const, content: reply }]
          .filter((message) => message.role === 'user')
          .map((message) => message.content.slice(0, 50))
      ).size
      const memoryHitCount = contextSources.filter(
        (source) =>
          (source.name === 'memory' || source.name === 'rag') && source.included
      ).length
      const complexity = assessConversationComplexity({
        turnCount: toolTurn,
        toolCallDepth: toolCalls.length,
        topicDiversity: Math.min(estimatedTopicCount, 10),
        memoryReferenceCount: memoryHitCount,
        elapsedTimeMinutes: 1,
      })
      adaptMemoryCapacity(agentId, complexity, conversationId)
    } catch {
      // 复杂度评估失败不阻塞主流程
    }
  }

  if (agentId && conversationId && reply) {
    extractTasksFromReply(agentId, conversationId, reply).catch((error) =>
      logger.error('异步任务提取失败', {
        agentId,
        conversationId,
        error: (error as Error).message,
      })
    )
  }

  if (agentId && conversationId && userMessage && validation && !validation.valid) {
    sedimentExperience(agentId, conversationId, {
      userMessage,
      reply,
      issues: validation.issues,
    }).catch(() => {})
  }

  if (agentId && userMessage && reply) {
    piEvolveIfPi(agentId, userMessage, reply).catch((error) =>
      logger.warn('Pi 进化失败', { agentId, error: (error as Error).message })
    )
    if (conversationId) {
      const harnessEval = evaluateTurnHarness({
        userInput: userMessage,
        reply,
        toolResults: toolCalls.map((call) => ({
          name: call.name,
          success: call.success,
          output: call.result,
        })),
        verificationScore: validation?.score ?? 1.0,
        verificationValid: validation?.valid ?? true,
      })
      createExecutionTrace({
        agentId,
        conversationId,
        userInput: userMessage,
        reasoningSteps: thinking ? [thinking] : [],
        toolCalls,
        finalReply: reply,
        category: harnessEval.category,
        feedback: harnessEval.feedback,
        retrievalEvidence,
      }).catch((error) =>
        logger.warn('轨迹捕获失败', { agentId, error: (error as Error).message })
      )
    }
  }
}
