// ====================================================
// Context Compiler：上下文编译层
// 将记忆、RAG、技能、工作流、知识库、工作空间和规则
// 编译为带预算与可观测性的单一系统提示。
// ====================================================

import { db } from '@/lib/db'
import { localRuntime } from '@/lib/local-runtime'
import { buildKnowledgeContext } from '@/lib/knowledge'
import { initAgentConfigFiles } from '@/lib/agent-config'
import { getAgenticRAGEngine } from '@/lib/agentic-rag'
import { getTraceManager, type OtelHerTrace } from '@/lib/otel-exporter'
import {
  parseWorkflowMentions,
  resolveWorkflow,
  executeWorkflow,
  formatWorkflowResult,
  type WorkflowExecutionResult,
} from '@/lib/workflow-engine'

export interface CompiledContextSource {
  name: 'memory' | 'rag' | 'skills' | 'workflow' | 'knowledge' | 'workspace' | 'rules'
  included: boolean
  bytes: number
  durationMs: number
  error?: string
}

export interface CompiledContext {
  systemPrompt: string
  workflowsExecuted: WorkflowExecutionResult[]
  sources: CompiledContextSource[]
  totalContextBytes: number
}

export interface CompileContextOptions {
  agentId?: string
  conversationId?: string
  userId?: string
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  defaultSystemPrompt: string
  trace?: OtelHerTrace
}

export async function compileExecutionContext(
  options: CompileContextOptions
): Promise<CompiledContext> {
  const { agentId, conversationId, userId, messages, defaultSystemPrompt, trace } = options
  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user')
  const lastUserContent = lastUserMessage?.content || ''
  const sources: CompiledContextSource[] = []
  const workflowsExecuted: WorkflowExecutionResult[] = []

  const timed = async (
    name: CompiledContextSource['name'],
    loader: () => Promise<string>
  ): Promise<string> => {
    const startedAt = Date.now()
    try {
      const content = await loader()
      sources.push({
        name,
        included: content.length > 0,
        bytes: content.length,
        durationMs: Date.now() - startedAt,
      })
      return content
    } catch (error) {
      sources.push({
        name,
        included: false,
        bytes: 0,
        durationMs: Date.now() - startedAt,
        error: (error as Error).message,
      })
      return ''
    }
  }

  const memoryContext = agentId && conversationId
    ? await timed('memory', () =>
        localRuntime.memory.buildContext(agentId, lastUserContent.slice(0, 200))
      )
    : ''

  const ragContext = agentId && conversationId
    ? await timed('rag', async () => {
        const startedAt = Date.now()
        const context = await getAgenticRAGEngine().buildFullContext({
          agentId,
          query: lastUserContent.slice(0, 500),
          sources: ['knowledge_base', 'memory'],
          enableWebSearch: false,
          enableCodeSearch: true,
          enableCrossValidation: true,
          maxRounds: 2,
          confidenceThreshold: 0.6,
        })
        if (context && trace) {
          getTraceManager()
            .traceRagRetrieve(
              trace,
              lastUserContent.slice(0, 300),
              ['knowledge_base', 'memory', 'codebase'],
              context.split('### ').length - 1,
              0.8,
              true,
              Date.now() - startedAt
            )
            .catch(() => {})
        }
        return context
      })
    : ''

  const workflowContext = lastUserMessage
    ? await timed('workflow', async () => {
        const mentions = parseWorkflowMentions(lastUserMessage.content)
        const contexts: string[] = []
        for (const mention of mentions) {
          const workflow = await resolveWorkflow(mention, userId)
          if (!workflow) continue
          const workflowInput = lastUserMessage.content
            .replace(/@[^\s@,，。.!！?？]{2,20}/g, '')
            .trim() || '请开始处理'
          try {
            const result = await executeWorkflow(workflow.id, workflowInput, userId)
            workflowsExecuted.push(result)
            contexts.push(formatWorkflowResult(result))
          } catch (error) {
            contexts.push(`🔧 工作流「${workflow.name}」执行失败：${(error as Error).message}`)
          }
        }
        return contexts.join('\n\n')
      })
    : ''

  const skillsContext = agentId
    ? await timed('skills', async () => {
        const { loadSkillsContext } = await import('@/lib/skills')
        return (await loadSkillsContext(agentId, lastUserContent)).context
      })
    : ''

  const knowledgeContext = agentId && lastUserMessage
    ? await timed('knowledge', () => buildKnowledgeContext(agentId, lastUserMessage.content))
    : ''

  const workspaceContext = agentId
    ? await timed('workspace', async () => {
        const { ensureWorkspace } = await import('@/lib/workspace')
        const workspacePath = await ensureWorkspace(agentId)
        return `## 当前工作空间\n路径：${workspacePath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。`
      })
    : ''

  const rulesContext = agentId
    ? await timed('rules', async () => {
        const { readFile } = await import('@/lib/workspace')
        await initAgentConfigFiles(agentId)
        const personality = (await readFile(agentId, 'personality.md').catch(() => '')).slice(-2000)
        const rules = (await readFile(agentId, 'rules.md').catch(() => '')).slice(-1500)
        if (!personality && !rules) return ''
        const sections: string[] = []
        if (personality) sections.push(`### 人格配置\n${personality}`)
        if (rules) sections.push(`### 行为规则\n${rules}`)
        return `## 智能体配置（已生效）\n以下是你的实时配置文件内容，请在对话中严格遵循：\n${sections.join('\n\n')}`
      })
    : ''

  const baseSystemPrompt = messages.find((message) => message.role === 'system')?.content || defaultSystemPrompt
  const sections: string[] = [baseSystemPrompt]
  const retrievedContext = ragContext
    ? `## 检索上下文（Agentic RAG）\n${ragContext}`
    : memoryContext
  if (retrievedContext) sections.push(retrievedContext)
  if (skillsContext) sections.push(skillsContext)
  if (workflowContext) {
    sections.push(`## 工作流执行结果（基于此结果回答用户）\n${workflowContext}`)
  }
  if (knowledgeContext) sections.push(`## 知识库参考\n${knowledgeContext}`)
  if (workspaceContext) {
    sections.push(workspaceContext)
    sections.push(rulesContext || '配置文件：personality.md（人格）、rules.md（规则）、capabilities.md（能力）')
  }

  const systemPrompt = sections.filter(Boolean).join('\n\n')
  return {
    systemPrompt,
    workflowsExecuted,
    sources,
    totalContextBytes: systemPrompt.length,
  }
}

export async function loadAgentRuntimeConfig(agentId?: string): Promise<{
  runtimeType: string
  runtimeConfig: Record<string, unknown>
  agentName: string
  agentType: string
}> {
  if (!agentId) {
    return { runtimeType: 'built-in', runtimeConfig: {}, agentName: '智能体', agentType: 'assistant' }
  }
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { runtime: true, runtimeConfig: true, name: true, type: true },
  })
  let runtimeConfig: Record<string, unknown> = {}
  try {
    runtimeConfig = JSON.parse(agent?.runtimeConfig || '{}')
  } catch {
    return {
      runtimeType: agent?.runtime || 'built-in',
      runtimeConfig: {},
      agentName: agent?.name || '智能体',
      agentType: agent?.type || 'assistant',
    }
  }
  return {
    runtimeType: agent?.runtime || 'built-in',
    runtimeConfig,
    agentName: agent?.name || '智能体',
    agentType: agent?.type || 'assistant',
  }
}
