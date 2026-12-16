// ====================================================
// 工作流引擎（从 hermes.ts 拆分）
// 负责：工作流解析、拓扑排序、链式执行、结果记录
// ====================================================

import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { createNamedLogger } from '@/lib/logger'
import { planWorkflowLayersWithMoonBit } from '@/lib/constraint/moonbit-runtime'
import { createProtocolSpan, scheduleTelemetryExport } from '@/lib/telemetry-exporter'
import { getTraceContext, createTraceContext } from '@/lib/trace-context'
import { fallbackTokenPolicy, optimizeChatMessages } from '@/lib/token-optimization'
import { resolveTokenOptimizationPolicy } from '@/lib/token-optimization-service'

const logger = createNamedLogger('workflow')

export interface WorkflowExecutionResult {
  workflowName: string
  success: boolean
  runId?: string
  status?: 'running' | 'suspended' | 'completed' | 'failed'
  resumeToken?: string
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

interface WorkflowRunCheckpoint {
  completedNodeIds: string[]
  outputs: Record<string, string>
  steps: WorkflowExecutionResult['steps']
  stepByNodeId?: Record<string, WorkflowExecutionResult['steps'][number]>
  totalTokens: number
  suspendedNodeId?: string
}

function parseRunCheckpoint(raw: string): WorkflowRunCheckpoint | null {
  try {
    const parsed = JSON.parse(raw || '{}')
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.completedNodeIds)) return null
    return {
      completedNodeIds: parsed.completedNodeIds as string[],
      outputs: (parsed.outputs as Record<string, string>) || {},
      steps: Array.isArray(parsed.steps) ? parsed.steps : [],
      stepByNodeId:
        parsed.stepByNodeId && typeof parsed.stepByNodeId === 'object'
          ? (parsed.stepByNodeId as Record<string, WorkflowExecutionResult['steps'][number]>)
          : undefined,
      totalTokens: typeof parsed.totalTokens === 'number' ? parsed.totalTokens : 0,
      suspendedNodeId: typeof parsed.suspendedNodeId === 'string' ? parsed.suspendedNodeId : undefined,
    }
  } catch {
    return null
  }
}

async function persistRunCheckpoint(
  runId: string,
  checkpoint: WorkflowRunCheckpoint,
  status: 'running' | 'suspended',
): Promise<void> {
  try {
    await db.workflowRun.update({
      where: { id: runId },
      data: {
        status,
        resumable: true,
        checkpoint: JSON.stringify(checkpoint),
        totalTokens: checkpoint.totalTokens,
        steps: JSON.stringify(checkpoint.steps),
        successSteps: checkpoint.steps.filter((step) => step.status === 'success').length,
        failedSteps: checkpoint.steps.filter((step) => step.status === 'failed').length,
      },
    })
  } catch (error) {
    logger.warn('工作流检查点持久化失败', { runId, error: (error as Error).message })
  }
}

export function validateWorkflowGraph(nodes: Array<{ id: string }>, edges: Array<{ from: string; to: string }>): string | null {
  const plan = planWorkflowLayersWithMoonBit(
    nodes.map((node) => node.id),
    edges
  )
  return plan.valid ? null : plan.error || '工作流存在环形依赖'
}

export function planWorkflowExecutionLayers<T extends { id: string }>(
  nodes: T[],
  edges: Array<{ from: string; to: string }>
): { valid: boolean; error?: string; layers: T[][]; flatOrder: T[] } {
  const plan = planWorkflowLayersWithMoonBit(
    nodes.map((node) => node.id),
    edges
  )
  if (!plan.valid) {
    return { valid: false, error: plan.error, layers: [], flatOrder: [] }
  }
  const nodeMap = new Map(nodes.map((node) => [node.id, node]))
  const layers = plan.layers.map((layerIds) =>
    layerIds.map((id) => nodeMap.get(id)!).filter(Boolean)
  )
  const flatOrder = plan.flatOrder
    .map((id) => nodeMap.get(id)!)
    .filter(Boolean)
  return { valid: true, layers, flatOrder }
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
  options?: { runId?: string },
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
  const plan = planWorkflowExecutionLayers(nodes, edges)
  if (!plan.valid) {
    return {
      workflowName: workflow.name,
      success: false,
      steps: [],
      finalOutput: plan.error || '工作流存在环形依赖',
      totalDuration: 0,
      totalTokens: 0,
    }
  }
  const order = plan.flatOrder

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
  const stepByNodeId = new Map<string, WorkflowExecutionResult['steps'][number]>()
  const steps: WorkflowExecutionResult['steps'] = []
  let totalTokens = 0
  const startTime = Date.now()

  // 持久化检查点：新建 run 或恢复已有 run
  let runId = options?.runId
  const completedNodeIds = new Set<string>()
  if (runId) {
    try {
      const existing = await db.workflowRun.findUnique({ where: { id: runId } })
      const checkpoint = existing ? parseRunCheckpoint(existing.checkpoint) : null
      if (existing && checkpoint && existing.status !== 'completed') {
        const nodeIdSet = new Set(nodes.map((node) => node.id))
        for (const nodeId of checkpoint.completedNodeIds) {
          if (nodeIdSet.has(nodeId)) completedNodeIds.add(nodeId)
        }
        for (const [nodeId, output] of Object.entries(checkpoint.outputs)) {
          if (nodeIdSet.has(nodeId)) outputs.set(nodeId, output)
        }
        if (checkpoint.stepByNodeId) {
          for (const [nodeId, step] of Object.entries(checkpoint.stepByNodeId)) {
            if (nodeIdSet.has(nodeId) && step) stepByNodeId.set(nodeId, step)
          }
        } else {
          // 兼容旧版检查点格式：按节点在拓扑序中的顺序回填
          const completedSet = new Set(checkpoint.completedNodeIds)
          const orderedCompletedIds = plan.flatOrder
            .map((node) => node.id)
            .filter((id) => completedSet.has(id))
          for (let index = 0; index < checkpoint.steps.length && index < orderedCompletedIds.length; index++) {
            const nodeId = orderedCompletedIds[index]
            if (nodeIdSet.has(nodeId)) stepByNodeId.set(nodeId, checkpoint.steps[index])
          }
        }
        totalTokens = checkpoint.totalTokens
        logger.info('恢复工作流检查点', { runId, completed: completedNodeIds.size })
      }
    } catch (error) {
      logger.warn('工作流检查点恢复失败，将重新执行', { runId, error: (error as Error).message })
      runId = undefined
    }
  }
  if (!runId) {
    try {
      const created = await db.workflowRun.create({
        data: {
          workflowId: workflow.id,
          createdBy: userId || '',
          workflowName: workflow.name,
          input: input.slice(0, 2000),
          status: 'running',
          resumable: true,
          nodeCount: nodes.length,
          edgeCount: edges.length,
        },
      })
      runId = created.id
    } catch (error) {
      logger.warn('工作流 run 记录创建失败，检查点持久化将跳过', { error: (error as Error).message })
    }
  }

  // 按 MoonBit 波前层（Wavefront Layers）并行扇出执行，跨层汇聚上游输出
  for (let layerIndex = 0; layerIndex < plan.layers.length; layerIndex++) {
    const layerNodes = plan.layers[layerIndex]
    const pendingNodes = layerNodes.filter((node) => !completedNodeIds.has(node.id))
    if (pendingNodes.length === 0) continue
    await Promise.all(
      pendingNodes.map(async (node) => {
        const agent = agentMap.get(node.agentId) as any
        if (!agent) {
          stepByNodeId.set(node.id, {
            agentName: node.agentName,
            agentType: node.agentType,
            output: '',
            status: 'skipped',
            duration: 0,
            tokens: 0,
          })
          return
        }

        const upstreamEdges = edges.filter((e) => e.to === node.id)
        if (
          upstreamEdges.some(
            (edge) => stepByNodeId.get(edge.from)?.status !== 'success'
          )
        ) {
          stepByNodeId.set(node.id, {
            agentName: node.agentName,
            agentType: node.agentType,
            output: '',
            status: 'skipped',
            duration: 0,
            tokens: 0,
          })
          return
        }

        const upstreamOutputs = upstreamEdges
          .map((e) => outputs.get(e.from))
          .filter((o): o is string => typeof o === 'string' && o.length > 0)

        const nodeInput =
          layerIndex === 0 || upstreamOutputs.length === 0
            ? input
            : upstreamOutputs.length === 1
              ? upstreamOutputs[0]
              : upstreamOutputs
                  .map((o, idx) => `【输入 ${idx + 1}】\n${o}`)
                  .join('\n\n')

        const nodeStart = Date.now()
        const context = getTraceContext() ?? createTraceContext()
        const nodeEvent = createProtocolSpan({
          traceId: context.traceId,
          parentSpanId: context.spanId,
          kind: 'workflow.node',
          startTime: nodeStart,
          resource: {
            'service.name': 't-agent',
            't_agent.agent.id': node.agentId,
          },
          attributes: {
            't_agent.workflow.id': workflow.id,
            't_agent.workflow.node.id': node.id,
            't_agent.workflow.wavefront_layer': layerIndex,
            't_agent.agent.id': node.agentId,
            't_agent.workflow.dependencies': upstreamEdges.map(
              (edge) => edge.from
            ),
          },
        })
        try {
          const messages = [
            {
              role: 'system' as const,
              content: agent.systemPrompt || `你是${agent.name}。`,
            },
            { role: 'user' as const, content: nodeInput },
          ]
          const resolvedTokenPolicy = await resolveTokenOptimizationPolicy(
            node.agentId,
            'workflow'
          )
          let tokenPlan = optimizeChatMessages(
            messages[0].content,
            messages.slice(1),
            resolvedTokenPolicy.policy
          )
          if (tokenPlan.status === 'budget_exceeded') {
            tokenPlan = optimizeChatMessages(
              messages[0].content,
              messages.slice(1),
              fallbackTokenPolicy(resolvedTokenPolicy.policy)
            )
          }
          if (tokenPlan.status === 'budget_exceeded') {
            throw new Error(`Token 预算不足：${tokenPlan.reason}`)
          }
          const reply = await chatCompletion(tokenPlan.messages, {
            model: await resolveModel(agent.model),
            temperature: node.config?.temperature ?? agent.temperature,
            maxTokens: tokenPlan.outputBudget,
          })
          const replyContent = reply.content
          const duration = Date.now() - nodeStart
          const tokens =
            reply.totalTokens ||
            Math.ceil((nodeInput.length + replyContent.length) / 3)
          totalTokens += tokens
          outputs.set(node.id, replyContent)
          stepByNodeId.set(node.id, {
            agentName: node.agentName,
            agentType: node.agentType,
            output: replyContent,
            status: 'success',
            duration,
            tokens,
          })
          scheduleTelemetryExport([
            {
              ...nodeEvent,
              status: 'completed',
              endTime: Date.now(),
              attributes: {
                ...nodeEvent.attributes,
                't_agent.workflow.result': 'success',
              },
            },
          ])
        } catch (e) {
          outputs.set(node.id, `[执行失败: ${(e as Error).message}]`)
          stepByNodeId.set(node.id, {
            agentName: node.agentName,
            agentType: node.agentType,
            output: '',
            status: 'failed',
            duration: Date.now() - nodeStart,
            tokens: 0,
          })
          scheduleTelemetryExport([
            {
              ...nodeEvent,
              status: 'failed',
              endTime: Date.now(),
              error: {
                category: 'workflow_node_error',
                message: (e as Error).message,
              },
              attributes: {
                ...nodeEvent.attributes,
                't_agent.workflow.result': 'failed',
              },
            },
          ])
        }
      })
    )
    for (const node of pendingNodes) completedNodeIds.add(node.id)
    if (runId) {
      const checkpointSteps = plan.flatOrder
        .filter((node) => completedNodeIds.has(node.id))
        .map((node) => stepByNodeId.get(node.id))
        .filter((step): step is WorkflowExecutionResult['steps'][number] => Boolean(step))
      const checkpointStepMap: Record<string, WorkflowExecutionResult['steps'][number]> = {}
      for (const nodeId of completedNodeIds) {
        const step = stepByNodeId.get(nodeId)
        if (step) checkpointStepMap[nodeId] = step
      }
      await persistRunCheckpoint(
        runId,
        {
          completedNodeIds: Array.from(completedNodeIds),
          outputs: Object.fromEntries(outputs),
          steps: checkpointSteps,
          stepByNodeId: checkpointStepMap,
          totalTokens,
        },
        'running',
      )
    }
  }

  for (const node of order) {
    const step = stepByNodeId.get(node.id)
    if (step && !steps.includes(step)) {
      steps.push(step)
    }
  }

  const finalOutput = outputs.get(order[order.length - 1]?.id || '') || ''

  // 记录执行历史（复用 run 行，标记完成并清理检查点）
  const success = steps.every((s) => s.status === 'success')
  try {
    if (runId) {
      await db.workflowRun.update({
        where: { id: runId },
        data: {
          finalOutput: finalOutput.slice(0, 10000),
          steps: JSON.stringify(steps),
          success,
          totalSteps: steps.length,
          successSteps: steps.filter((s) => s.status === 'success').length,
          failedSteps: steps.filter((s) => s.status === 'failed').length,
          totalTokens,
          totalDuration: Date.now() - startTime,
          nodeCount: nodes.length,
          edgeCount: edges.length,
          status: success ? 'completed' : 'failed',
          resumable: false,
          checkpoint: '',
        },
      })
    } else {
      await db.workflowRun.create({
        data: {
          workflowId: workflow.id,
          createdBy: userId || '',
          workflowName: workflow.name,
          input: input.slice(0, 2000),
          finalOutput: finalOutput.slice(0, 10000),
          steps: JSON.stringify(steps),
          success,
          totalSteps: steps.length,
          successSteps: steps.filter((s) => s.status === 'success').length,
          failedSteps: steps.filter((s) => s.status === 'failed').length,
          totalTokens,
          totalDuration: Date.now() - startTime,
          nodeCount: nodes.length,
          edgeCount: edges.length,
          status: success ? 'completed' : 'failed',
          resumable: false,
        },
      })
    }
  } catch (e) {
    logger.error('工作流执行历史保存失败', { workflowId, error: (e as Error).message })
  }

  return {
    workflowName: workflow.name,
    success,
    runId,
    status: success ? 'completed' : 'failed',
    steps,
    finalOutput,
    totalDuration: Date.now() - startTime,
    totalTokens,
  }
}

/** 恢复被中断（进程崩溃/HITL 暂停）的工作流运行 */
export async function resumeWorkflowRun(runId: string): Promise<WorkflowExecutionResult> {
  const run = await db.workflowRun.findUnique({ where: { id: runId } })
  if (!run) {
    return {
      workflowName: `run-${runId}`,
      success: false,
      steps: [],
      finalOutput: '工作流运行记录不存在',
      totalDuration: 0,
      totalTokens: 0,
    }
  }
  if (!run.workflowId) {
    return {
      workflowName: run.workflowName,
      success: false,
      runId,
      steps: [],
      finalOutput: '工作流已删除，无法恢复',
      totalDuration: 0,
      totalTokens: 0,
    }
  }
  return executeWorkflow(run.workflowId, run.input, run.createdBy || undefined, { runId })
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
