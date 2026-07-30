// ====================================================
// 工作流引擎（从 hermes.ts 拆分）
// 负责：工作流解析、拓扑排序、链式执行、结果记录
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { createNamedLogger } from '@/lib/logger'
import { createProtocolSpan, scheduleTelemetryExport } from '@/lib/telemetry-exporter'
import { getTraceContext, createTraceContext } from '@/lib/trace-context'
import { fallbackTokenPolicy, optimizeChatMessages } from '@/lib/token-optimization'
import { resolveTokenOptimizationPolicy } from '@/lib/token-optimization-service'

const logger = createNamedLogger('workflow')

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

export function validateWorkflowGraph(nodes: Array<{ id: string }>, edges: Array<{ from: string; to: string }>): string | null {
  const ids = new Set(nodes.map((node) => node.id))
  if (nodes.length === 0) return '工作流缺少节点'
  if (edges.some((edge) => !ids.has(edge.from) || !ids.has(edge.to))) return '工作流包含不存在的节点引用'
  const inDegree = new Map(nodes.map((node) => [node.id, 0]))
  const adjacency = new Map(nodes.map((node) => [node.id, [] as string[]]))
  for (const edge of edges) {
    adjacency.get(edge.from)!.push(edge.to)
    inDegree.set(edge.to, (inDegree.get(edge.to) || 0) + 1)
  }
  const queue = nodes.filter((node) => inDegree.get(node.id) === 0)
  let visited = 0
  while (queue.length) {
    const node = queue.shift()!
    visited++
    for (const next of adjacency.get(node.id) || []) {
      const degree = (inDegree.get(next) || 0) - 1
      inDegree.set(next, degree)
      if (degree === 0) queue.push({ id: next })
    }
  }
  return visited === nodes.length ? null : '工作流存在环形依赖'
}

// 解析用户消息中的 @工作流名 引用
export function parseWorkflowMentions(content: string): string[] {
  const matches = content.match(/@([^\s@,，。.!！?？]{2,20})/g) || []
  return matches.map((m) => m.slice(1)).filter(Boolean)
}

// 查找匹配的工作流（模糊匹配名称）
export async function resolveWorkflow(name: string, userId?: string) {
  const workflows = await db.workflow.findMany({
    where: {
      name: { contains: name },
      ...(userId ? { OR: [{ createdBy: userId }, { createdBy: '' }] } : { createdBy: '' }),
    },
    include: { nodes: true, edges: true },
    orderBy: { updatedAt: 'desc' },
    take: 2,
  })
  const exact = workflows.filter((workflow) => workflow.name === name)
  return exact.length === 1 ? exact[0] : workflows.length === 1 ? workflows[0] : null
}

// 执行工作流（复用 /api/workflows/run 的逻辑）
export async function executeWorkflow(
  workflowId: string,
  input: string,
  userId?: string,
): Promise<WorkflowExecutionResult> {
  const workflow = await db.workflow.findUnique({
    where: { id: workflowId },
    include: { nodes: true, edges: true },
  })
  if (!workflow) {
    return {
      workflowName: `workflow-${workflowId}`,
      success: false,
      steps: [],
      finalOutput: '工作流不存在',
      totalDuration: 0,
      totalTokens: 0,
    }
  }
  if (userId && workflow.createdBy !== userId && workflow.createdBy !== '') {
    return {
      workflowName: workflow.name,
      success: false,
      steps: [],
      finalOutput: '无权执行该工作流',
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
  const graphError = validateWorkflowGraph(nodes, edges)
  if (graphError) {
    return { workflowName: workflow.name, success: false, steps: [], finalOutput: graphError, totalDuration: 0, totalTokens: 0 }
  }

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
  const order: typeof nodes = []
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

  // 查询 agent 配置
  const agentIds = Array.from(new Set(nodes.map((n) => n.agentId)))
  const agents = await db.agent.findMany({
    where: {
      id: { in: agentIds },
      ...(userId ? { createdBy: userId } : {}),
    },
  })
  const agentMap = new Map(agents.map((a) => [a.id, a]))

  const outputs = new Map<string, string>()
  const steps: WorkflowExecutionResult['steps'] = []
  let totalTokens = 0
  const startTime = Date.now()

  for (let i = 0; i < order.length; i++) {
    const node = order[i]
    const agent = agentMap.get(node.agentId) as any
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
    const upstreamOutputs = upstreamEdges
      .map((e) => outputs.get(e.from))
      .filter((o): o is string => typeof o === 'string' && o.length > 0)
    if (upstreamEdges.some((edge) => steps.find((step, index) => order[index]?.id === edge.from)?.status !== 'success')) {
      steps.push({ agentName: node.agentName, agentType: node.agentType, output: '', status: 'skipped', duration: 0, tokens: 0 })
      continue
    }
    let nodeInput = ''
    if (i === 0 || upstreamOutputs.length === 0) {
      nodeInput = input
    } else {
      nodeInput = upstreamOutputs.length === 1
        ? upstreamOutputs[0]
        : upstreamOutputs.map((o, idx) => `【输入 ${idx + 1}】\n${o}`).join('\n\n')
    }

    const nodeStart = Date.now()
    const context = getTraceContext() ?? createTraceContext()
    const nodeEvent = createProtocolSpan({
      traceId: context.traceId,
      parentSpanId: context.spanId,
      kind: 'workflow.node',
      startTime: nodeStart,
      resource: { 'service.name': 't-agent', 't_agent.agent.id': node.agentId },
      attributes: {
        't_agent.workflow.id': workflow.id,
        't_agent.workflow.node.id': node.id,
        't_agent.agent.id': node.agentId,
        't_agent.workflow.dependencies': upstreamEdges.map((edge) => edge.from),
      },
    })
    try {
      const messages = [
        { role: 'system' as const, content: agent.systemPrompt || `你是${agent.name}。` },
        { role: 'user' as const, content: nodeInput },
      ]
      const resolvedTokenPolicy = await resolveTokenOptimizationPolicy(node.agentId, 'workflow')
      let tokenPlan = optimizeChatMessages(messages[0].content, messages.slice(1), resolvedTokenPolicy.policy)
      if (tokenPlan.status === 'budget_exceeded') {
        tokenPlan = optimizeChatMessages(messages[0].content, messages.slice(1), fallbackTokenPolicy(resolvedTokenPolicy.policy))
      }
      if (tokenPlan.status === 'budget_exceeded') throw new Error(`Token 预算不足：${tokenPlan.reason}`)
      const reply = await chatCompletion(tokenPlan.messages, {
        model: await resolveModel(agent.model),
        temperature: node.config?.temperature ?? agent.temperature,
        maxTokens: tokenPlan.outputBudget,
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
      scheduleTelemetryExport([{ ...nodeEvent, status: 'completed', endTime: Date.now(), attributes: { ...nodeEvent.attributes, 't_agent.workflow.result': 'success' } }])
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
      scheduleTelemetryExport([{ ...nodeEvent, status: 'failed', endTime: Date.now(), error: { category: 'workflow_node_error', message: (e as Error).message }, attributes: { ...nodeEvent.attributes, 't_agent.workflow.result': 'failed' } }])
    }
  }

  const finalOutput = outputs.get(order[order.length - 1]?.id || '') || ''

  // 记录执行历史
  try {
    await db.workflowRun.create({
      data: {
        workflowId: workflow.id,
        createdBy: userId || '',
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
  } catch (e) {
    logger.error('工作流执行历史保存失败', { workflowId, error: (e as Error).message })
  }

  return {
    workflowName: workflow.name,
    success: steps.every((s) => s.status === 'success'),
    steps,
    finalOutput,
    totalDuration: Date.now() - startTime,
    totalTokens,
  }
}

// 格式化工作流执行结果为文本
export function formatWorkflowResult(result: WorkflowExecutionResult): string {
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
