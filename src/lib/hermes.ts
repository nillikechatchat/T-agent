// ====================================================
// Hermes 运行时：底座 LLM 调用层
// 所有对话默认经过 Hermes 主管智能体，具备：
// 1. 记忆系统（跨会话上下文注入）
// 2. 工作流工具（@工作流名 触发链式执行）
// 3. 智能体调度（@智能体名 路由到对应 agent 配置）
// 4. 统一 Markdown + a2ui 输出
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion } from '@/lib/llm'
import { executeWithRuntime, type RuntimeType, type RuntimeMessage, type RuntimeOptions } from '@/lib/runtime'
import { localRuntime } from '@/lib/local-runtime'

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
- 保持专业、简洁、有条理`

export interface HermesOptions {
  model?: string
  temperature?: number
  agentId?: string // 当前对话绑定的智能体（用于读取其配置）
  conversationId?: string // 当前会话 ID（用于排除自身，避免记忆循环）
}

export interface WorkflowExecutionResult {
  workflowName: string
  success: boolean
  steps: Array<{
    agentName: string
    agentType: string
    output: string
    status: string
    duration: number
    tokens: number
  }>
  finalOutput: string
  totalDuration: number
  totalTokens: number
}

// 解析用户消息中的 @工作流名 引用
export function parseWorkflowMentions(content: string): string[] {
  const matches = content.match(/@([^\s@,，。.!！?？]{2,20})/g) || []
  return matches.map((m) => m.slice(1)).filter(Boolean)
}

// 查找匹配的工作流（模糊匹配名称）
export async function resolveWorkflow(name: string) {
  const workflows = await db.workflow.findMany({
    where: { name: { contains: name } },
    include: { nodes: true, edges: true },
    take: 1,
  })
  return workflows[0] || null
}

// 执行工作流（复用 /api/workflows/run 的逻辑）
export async function executeWorkflow(
  workflowId: string,
  input: string
): Promise<WorkflowExecutionResult> {
  const workflow = await db.workflow.findUnique({
    where: { id: workflowId },
    include: { nodes: true, edges: true },
  })
  if (!workflow) {
    return {
      workflowName: name,
      success: false,
      steps: [],
      finalOutput: '工作流不存在',
      totalDuration: 0,
      totalTokens: 0,
    }
  }

  const nodes = workflow.nodes.map((n) => ({
    id: n.id,
    agentId: n.agentId,
    agentName: n.agentName,
    agentType: n.agentType,
    config: JSON.parse(n.config || '{}'),
  }))
  const edges = workflow.edges.map((e) => ({ from: e.fromNodeId, to: e.toNodeId }))

  // 拓扑排序
  const inDegree = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const n of nodes) {
    inDegree.set(n.id, 0)
    adj.set(n.id, [])
  }
  for (const e of edges) {
    adj.get(e.from)?.push(e.to)
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1)
  }
  const queue = nodes.filter((n) => (inDegree.get(n.id) || 0) === 0)
  const order = []
  while (queue.length > 0) {
    const node = queue.shift()!
    order.push(node)
    for (const next of adj.get(node.id) || []) {
      const deg = (inDegree.get(next) || 0) - 1
      inDegree.set(next, deg)
      if (deg === 0) {
        const n = nodes.find((x) => x.id === next)
        if (n) queue.push(n)
      }
    }
  }
  for (const n of nodes) {
    if (!order.find((r) => r.id === n.id)) order.push(n)
  }

  // 查询 agent 配置
  const agentIds = Array.from(new Set(nodes.map((n) => n.agentId)))
  const agents = await db.agent.findMany({ where: { id: { in: agentIds } } })
  const agentMap = new Map(agents.map((a) => [a.id, a]))

  const outputs = new Map<string, string>()
  const steps: WorkflowExecutionResult['steps'] = []
  let totalTokens = 0
  const startTime = Date.now()

  for (let i = 0; i < order.length; i++) {
    const node = order[i]
    const agent = agentMap.get(node.agentId)
    if (!agent) {
      steps.push({
        agentName: node.agentName,
        agentType: node.agentType,
        output: '',
        status: 'skipped',
        duration: 0,
        tokens: 0,
      })
      continue
    }

    const upstreamEdges = edges.filter((e) => e.to === node.id)
    const upstreamOutputs = upstreamEdges.map((e) => outputs.get(e.from)).filter(Boolean)
    let nodeInput = ''
    if (i === 0 || upstreamOutputs.length === 0) {
      nodeInput = input
    } else {
      nodeInput = upstreamOutputs.length === 1
        ? upstreamOutputs[0]
        : upstreamOutputs.map((o, idx) => `【输入 ${idx + 1}】\n${o}`).join('\n\n')
    }

    const nodeStart = Date.now()
    try {
      const messages = [
        { role: 'system' as const, content: agent.systemPrompt || `你是${agent.name}。` },
        { role: 'user' as const, content: nodeInput },
      ]
      const reply = await chatCompletion(messages, {
        model: agent.model || 'glm-4.6',
        temperature: node.config?.temperature ?? agent.temperature,
      })
      const replyContent = reply.content
      const duration = Date.now() - nodeStart
      const tokens = reply.totalTokens || Math.ceil((nodeInput.length + replyContent.length) / 3)
      totalTokens += tokens
      outputs.set(node.id, replyContent)
      steps.push({
        agentName: node.agentName,
        agentType: node.agentType,
        output: replyContent,
        status: 'success',
        duration,
        tokens,
      })
    } catch (e) {
      outputs.set(node.id, `[执行失败: ${(e as Error).message}]`)
      steps.push({
        agentName: node.agentName,
        agentType: node.agentType,
        output: '',
        status: 'failed',
        duration: Date.now() - nodeStart,
        tokens: 0,
      })
    }
  }

  const finalOutput = outputs.get(order[order.length - 1]?.id || '') || ''

  // 记录执行历史
  try {
    await db.workflowRun.create({
      data: {
        workflowId: workflow.id,
        workflowName: workflow.name,
        input: input.slice(0, 2000),
        finalOutput: finalOutput.slice(0, 10000),
        steps: JSON.stringify(steps),
        success: steps.every((s) => s.status === 'success'),
        totalSteps: steps.length,
        successSteps: steps.filter((s) => s.status === 'success').length,
        failedSteps: steps.filter((s) => s.status === 'failed').length,
        totalTokens,
        totalDuration: Date.now() - startTime,
        nodeCount: nodes.length,
        edgeCount: edges.length,
      },
    })
  } catch {}

  return {
    workflowName: workflow.name,
    success: steps.every((s) => s.status === 'success'),
    steps,
    finalOutput,
    totalDuration: Date.now() - startTime,
    totalTokens,
  }
}

// 构建记忆上下文（跨会话）
async function buildMemoryContext(agentId: string, currentConvId: string): Promise<string> {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
  const otherConvs = await db.conversation.findMany({
    where: {
      agentId,
      id: { not: currentConvId },
      updatedAt: { gte: weekAgo },
    },
    orderBy: { updatedAt: 'desc' },
    take: 3,
    select: { id: true, title: true },
  })
  const memories: string[] = []
  for (const oc of otherConvs) {
    const msgs = await db.message.findMany({
      where: { conversationId: oc.id, role: 'user' },
      orderBy: { createdAt: 'asc' },
      take: 3,
      select: { content: true },
    })
    if (msgs.length > 0) {
      memories.push(`【${oc.title}】${msgs.map((m) => m.content.slice(0, 100)).join(' | ')}`)
    }
  }
  if (memories.length === 0) return ''
  return `\n\n## 跨会话记忆（近 7 天用户偏好与历史）\n${memories.join('\n')}\n\n请在回复中适当引用这些记忆，保持对话连贯性。`
}

// 格式化工作流执行结果为文本
function formatWorkflowResult(result: WorkflowExecutionResult): string {
  const lines = [
    `🔧 工作流「${result.workflowName}」执行完成`,
    `状态：${result.success ? '✅ 全部成功' : '⚠️ 部分失败'} · ${result.steps.length} 步 · ${result.totalTokens} tokens · ${result.totalDuration}ms`,
    '',
    '## 各步骤输出',
  ]
  result.steps.forEach((s, i) => {
    lines.push(`### 步骤 ${i + 1}：${s.agentName}（${s.agentType}）${s.status === 'success' ? '✓' : '✗'}`)
    lines.push(`耗时 ${s.duration}ms · ${s.tokens} tokens`)
    if (s.output) {
      lines.push('输出：')
      lines.push(s.output.slice(0, 800))
      if (s.output.length > 800) lines.push('...（截断）')
    }
    lines.push('')
  })
  lines.push('## 最终输出')
  lines.push(result.finalOutput.slice(0, 1500))
  return lines.join('\n')
}

// ====================================================
// Hermes 统一入口：对话消息处理
// ====================================================
export async function hermesChat(
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>,
  options: HermesOptions = {}
): Promise<{ reply: string; workflowsExecuted: WorkflowExecutionResult[]; inputTokens: number; outputTokens: number; totalTokens: number }> {
  const { model = 'glm-4.6', temperature = 0.7, agentId, conversationId } = options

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

  // 3. 构建最终系统提示
  const baseSystemPrompt = messages.find((m) => m.role === 'system')?.content || HERMES_SYSTEM_PROMPT
  const fullSystemPrompt = baseSystemPrompt + memoryContext + (workflowContext ? `\n\n## 工作流执行结果（基于此结果回答用户）${workflowContext}` : '')

  // 4. 构建运行时消息
  const runtimeMessages: RuntimeMessage[] = [
    { role: 'system', content: fullSystemPrompt },
    ...messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role, content: m.content })),
  ]

  // 5. 通过运行时注册表执行（支持 built-in / hermes / openclaw / kimi / minimax / mimo / atomcode）
  // 获取平台配置的模型信息，传递给 CLI 运行时（通过环境变量 OPENAI_API_KEY/BASE_URL/MODEL）
  // 这样 CLI 会使用平台自带的模型，而非 CLI 自身的配置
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
      // 获取平台模型配置失败，CLI 将使用自身配置（若 CLI 也未配置则失败回退到系统聊天）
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
    fallbackToBuiltin: true, // CLI 调用失败时回退到系统聊天模式（chatCompletion）
    // 传递 agentId 供 HermesRuntime ReAct 循环使用（工具执行/记忆/Skills 需要）
    ...((agentId ? { agentId } : {}) as Record<string, unknown>),
  }

  let reply = ''
  let fallbackUsed = false
  let inputTokens = 0
  let outputTokens = 0
  let totalTokens = 0
  try {
    const result = await executeWithRuntime(runtimeType, runtimeMessages, runtimeOptions)
    reply = result.content
    fallbackUsed = !!result.fallbackUsed
    inputTokens = result.inputTokens ?? 0
    outputTokens = result.outputTokens ?? 0
    totalTokens = result.totalTokens ?? 0
  } catch (e) {
    reply = `抱歉，运行时「${runtimeType}」调用出错：${(e as Error).message}`
  }

  // 6. 如果有工作流执行，在回复末尾追加调度标注
  if (workflowsExecuted.length > 0) {
    const agentNames = [...new Set(workflowsExecuted.flatMap((w) => w.steps.map((s) => s.agentName)))]
    reply += `\n\n📎 调度：${agentNames.join('、')}`
  }

  // 7. 异步提取记忆（不阻塞回复）
  if (agentId && conversationId && lastUserMsg) {
    localRuntime.memory
      .extractFromConversation(agentId, conversationId, [
        { role: 'user', content: lastUserMsg.content },
        { role: 'assistant', content: reply },
      ])
      .catch(() => {}) // 静默失败，不影响主流程
  }

  // 8. 异步从助手回复中提取任务（不阻塞回复）
  if (agentId && conversationId && reply) {
    extractTasksFromReply(agentId, conversationId, reply).catch(() => {})
  }

  return { reply, workflowsExecuted, inputTokens, outputTokens, totalTokens }
}

// 从助手回复中提取可执行任务
async function extractTasksFromReply(agentId: string, conversationId: string, reply: string): Promise<void> {
  // 快速检测：回复中是否包含任务相关关键词
  const taskKeywords = ['待办', '任务', '下一步', 'action item', 'todo', '需要完成', '建议', '计划', '步骤']
  const hasTaskSignal = taskKeywords.some(kw => reply.toLowerCase().includes(kw.toLowerCase()))
  if (!hasTaskSignal) return

  try {
    const prompt = `分析以下 AI 助手的回复，提取其中隐含的可执行任务（action items）。

回复内容：
${reply.slice(0, 2000)}

提取规则：
- 只提取明确的、可执行的任务
- 每个任务包含 title（简短标题）和 description（描述）
- priority: low/medium/high/urgent
- 如果没有明确任务，返回空数组 []

返回 JSON 数组：
[{"title":"任务标题","description":"任务描述","priority":"medium"}]`

    const taskReply = await chatCompletion(
      [
        { role: 'system', content: '你是任务提取助手，只返回 JSON 数组。' },
        { role: 'user', content: prompt },
      ],
      { temperature: 0.3 }
    )
    const taskReplyContent = taskReply.content

    const jsonMatch = taskReplyContent.match(/\[[\s\S]*\]/)
    if (!jsonMatch) return

    const tasks = JSON.parse(jsonMatch[0]) as Array<{
      title: string; description: string; priority: string
    }>

    for (const task of tasks.slice(0, 5)) {
      // 避免重复创建（检查最近是否有相同标题的任务）
      const existing = await db.task.findFirst({
        where: { agentId, title: task.title, createdAt: { gte: new Date(Date.now() - 3600000) } },
        select: { id: true },
      })
      if (existing) continue

      await db.task.create({
        data: {
          agentId,
          title: task.title,
          description: `${task.description || ''}\n\n来源：对话自动提取`,
          priority: ['low', 'medium', 'high', 'urgent'].includes(task.priority) ? task.priority : 'medium',
          status: 'pending',
          progress: 0,
        },
      })
    }
  } catch (e) {
    console.error('Task extraction failed:', e)
  }
}
