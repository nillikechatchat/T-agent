// ====================================================
// Context Compiler：上下文编译层
// 将记忆、RAG、技能、工作流、知识库、工作空间和规则
// 编译为带预算与可观测性的单一系统提示。
// ====================================================

import { db } from '@/lib/db'
import { localRuntime } from '@/lib/local-runtime'
import { buildMemoryBlockContext } from '@/lib/memory-blocks'
import { buildPersonalContext } from '@/lib/personal-agent'
import { buildKnowledgeContext } from '@/lib/knowledge'
import { initAgentConfigFiles } from '@/lib/agent-config'
import { getAgenticRAGEngine } from '@/lib/agentic-rag'
import { getTraceManager, type OtelHerTrace } from '@/lib/otel-exporter'
import { loadSkillsContext } from '@/lib/skills'
import type { MemoryEvidence } from '@/lib/memory-learning'
import { ensureWorkspace, readFile } from '@/lib/workspace'
import {
  parseWorkflowMentions,
  resolveWorkflow,
  executeWorkflow,
  formatWorkflowResult,
  type WorkflowExecutionResult,
} from '@/lib/workflow-engine'

export interface CompiledContextSource {
  name: 'memory' | 'rag' | 'skills' | 'workflow' | 'knowledge' | 'workspace' | 'rules' | 'memory_blocks' | 'personal'
  included: boolean
  bytes: number
  durationMs: number
  error?: string
}

export interface CompiledContext {
  systemPrompt: string
  stablePrefix?: string
  workflowsExecuted: WorkflowExecutionResult[]
  sources: CompiledContextSource[]
  totalContextBytes: number
  retrievalEvidence: MemoryEvidence[]
}

export interface CompileContextOptions {
  agentId?: string
  conversationId?: string
  userId?: string
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  defaultSystemPrompt: string
  trace?: OtelHerTrace
  evolutionOverrides?: {
    personality?: string
    rules?: string
  } | null
  evaluationMode?: boolean
}

export async function compileExecutionContext(
  options: CompileContextOptions
): Promise<CompiledContext> {
  const { agentId, conversationId, userId, messages, defaultSystemPrompt, trace, evolutionOverrides, evaluationMode } = options
  const lastUserMessage = [...messages].reverse().find((message) => message.role === 'user')
  const lastUserContent = lastUserMessage?.content || ''
  const workflowsExecuted: WorkflowExecutionResult[] = []
  let directMemoryEvidence: MemoryEvidence[] = []
  let ragMemoryEvidence: MemoryEvidence[] = []

  const timed = async (
    name: CompiledContextSource['name'],
    loader: () => Promise<string>
  ): Promise<{ content: string; source: CompiledContextSource }> => {
    const startedAt = Date.now()
    try {
      const content = await loader()
      return {
        content,
        source: {
          name,
          included: content.length > 0,
          bytes: content.length,
          durationMs: Date.now() - startedAt,
        },
      }
    } catch (error) {
      return {
        content: '',
        source: {
          name,
          included: false,
          bytes: 0,
          durationMs: Date.now() - startedAt,
          error: (error as Error).message,
        },
      }
    }
  }

  const [
    memoryRes,
    ragRes,
    workflowRes,
    skillsRes,
    knowledgeRes,
    workspaceRes,
    rulesRes,
    memoryBlocksRes,
    personalRes,
  ] = await Promise.all([
    agentId && conversationId
      ? timed('memory', async () => {
          const query = lastUserContent.slice(0, 200)
          if (typeof localRuntime.memory.buildContextWithEvidence === 'function') {
            const result = await localRuntime.memory.buildContextWithEvidence(agentId, query)
            directMemoryEvidence = result.evidence
            return result.context
          }
          return localRuntime.memory.buildContext(agentId, query)
        })
      : Promise.resolve(null),
    agentId && conversationId
      ? timed('rag', async () => {
          const startedAt = Date.now()
          const engine = getAgenticRAGEngine()
          const options = {
            agentId,
            query: lastUserContent.slice(0, 500),
            sources: ['knowledge_base', 'memory'],
            enableWebSearch: false,
            enableCodeSearch: true,
            enableCrossValidation: true,
            maxRounds: 2,
            confidenceThreshold: 0.6,
          }
          let context = ''
          if (typeof engine.buildFullContextWithDetails === 'function') {
            const result = await engine.buildFullContextWithDetails(options)
            context = result.context
            ragMemoryEvidence = result.memoryEvidence
          } else {
            context = await engine.buildFullContext(options)
          }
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
      : Promise.resolve(null),
    lastUserMessage && !evaluationMode
      ? timed('workflow', async () => {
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
      : Promise.resolve(null),
    agentId
      ? timed('skills', async () => {
          return (await loadSkillsContext(agentId, lastUserContent)).context
        })
      : Promise.resolve(null),
    agentId && lastUserMessage
      ? timed('knowledge', () => buildKnowledgeContext(agentId, lastUserMessage.content))
      : Promise.resolve(null),
    agentId
      ? timed('workspace', async () => {
          const workspacePath = await ensureWorkspace(agentId)
          return `## 当前工作空间\n路径：${workspacePath}\n你可以在回复中输出代码块，系统会自动将代码保存到 output/ 目录。`
        })
      : Promise.resolve(null),
    agentId
      ? evolutionOverrides && (evolutionOverrides.personality || evolutionOverrides.rules)
        ? timed('rules', async () => {
            const sections: string[] = []
            if (evolutionOverrides.personality) sections.push(`### 人格配置\n${evolutionOverrides.personality.slice(-2000)}`)
            if (evolutionOverrides.rules) sections.push(`### 行为规则\n${evolutionOverrides.rules.slice(-1500)}`)
            return `## 智能体配置（进化评测候选，未发布）\n${sections.join('\n\n')}`
          })
        : timed('rules', async () => {
            await initAgentConfigFiles(agentId)
            const personalityRaw = await readFile(agentId, 'personality.md').catch(() => '')
            const rulesRaw = await readFile(agentId, 'rules.md').catch(() => '')
            const personality = personalityRaw.slice(-2000)
            const rules = rulesRaw.slice(-1500)
            if (!personality && !rules) return ''
            const sections: string[] = []
            if (personality) sections.push(`### 人格配置\n${personality}`)
            if (rules) sections.push(`### 行为规则\n${rules}`)
            return `## 智能体配置（已生效）\n以下是你的实时配置文件内容，请在对话中严格遵循：\n${sections.join('\n\n')}`
          })
      : Promise.resolve(null),
    agentId
      ? timed('memory_blocks', () => buildMemoryBlockContext(agentId))
      : Promise.resolve(null),
    agentId
      ? timed('personal', async () => {
          const runtime = await loadAgentRuntimeConfig(agentId)
          if (runtime.agentType !== 'personal') return ''
          return buildPersonalContext(agentId)
        })
      : Promise.resolve(null),
  ])

  const sources: CompiledContextSource[] = [
    memoryRes,
    ragRes,
    workflowRes,
    skillsRes,
    knowledgeRes,
    workspaceRes,
    rulesRes,
    memoryBlocksRes,
    personalRes,
  ]
    .filter((item): item is { content: string; source: CompiledContextSource } => item !== null)
    .map((item) => item.source)

  const memoryContext = memoryRes?.content || ''
  const ragContext = ragRes?.content || ''
  const workflowContext = workflowRes?.content || ''
  const skillsContext = skillsRes?.content || ''
  const knowledgeContext = knowledgeRes?.content || ''
  const workspaceContext = workspaceRes?.content || ''
  const rulesContext = rulesRes?.content || ''
  const memoryBlocksContext = memoryBlocksRes?.content || ''
  const personalContext = personalRes?.content || ''

  const baseSystemPrompt = messages.find((message) => message.role === 'system')?.content || defaultSystemPrompt
  const staticSections: string[] = [baseSystemPrompt]
  if (memoryBlocksContext) staticSections.push(memoryBlocksContext)
  if (workspaceContext || rulesContext) {
    if (workspaceContext) staticSections.push(workspaceContext)
    staticSections.push(rulesContext || '配置文件：personality.md（人格）、rules.md（规则）、capabilities.md（能力）')
  }
  const stablePrefix = staticSections.filter(Boolean).join('\n\n')

  const dynamicSections: string[] = []
  if (personalContext) dynamicSections.push(personalContext)
  if (skillsContext) dynamicSections.push(skillsContext)
  const retrievedContext = ragContext
    ? `## 检索上下文（Agentic RAG）\n${ragContext}`
    : memoryContext
  if (retrievedContext) dynamicSections.push(retrievedContext)
  if (knowledgeContext) dynamicSections.push(`## 知识库参考\n${knowledgeContext}`)
  if (workflowContext) {
    dynamicSections.push(`## 工作流执行结果（基于此结果回答用户）\n${workflowContext}`)
  }

  const systemPrompt = [...staticSections, ...dynamicSections].filter(Boolean).join('\n\n')
  const retrievalEvidence = ragContext ? ragMemoryEvidence : directMemoryEvidence
  return {
    systemPrompt,
    stablePrefix,
    workflowsExecuted,
    sources,
    totalContextBytes: systemPrompt.length,
    retrievalEvidence,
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
