import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { chatCompletion, resolveModel } from '@/lib/llm'
import { requireSession } from '@/lib/session-guard'
import { rateLimit } from '@/lib/rate-limit'
import { enforceUsageQuota } from '@/lib/quota-response'
import { logger } from '@/lib/logger'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// 工作流真实执行：拓扑排序后链式调用 LLM，节点间传递输出
interface RunNode {
  id: string
  agentId: string
  agentName: string
  agentType: string
  config: { temperature: number; maxTokens: number }
}

interface RunEdge {
  from: string
  to: string
}

// 拓扑排序（Kahn 算法）
function topoSort(nodes: RunNode[], edges: RunEdge[]): RunNode[] {
  const inDegree = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const n of nodes) {
    inDegree.set(n.id, 0)
    adj.set(n.id, [])
  }
  for (const e of edges) {
    if (!adj.has(e.from)) adj.set(e.from, [])
    adj.get(e.from)!.push(e.to)
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1)
  }
  const queue = nodes.filter((n) => (inDegree.get(n.id) || 0) === 0)
  const result: RunNode[] = []
  while (queue.length > 0) {
    const node = queue.shift()!
    result.push(node)
    const nexts = adj.get(node.id) || []
    for (const next of nexts) {
      const deg = (inDegree.get(next) || 0) - 1
      inDegree.set(next, deg)
      if (deg === 0) {
        const n = nodes.find((x) => x.id === next)
        if (n) queue.push(n)
      }
    }
  }
  // 处理环（未排序的节点追加到末尾）
  for (const n of nodes) {
    if (!result.find((r) => r.id === n.id)) result.push(n)
  }
  return result
}

export async function POST(req: NextRequest) {
  let sessionUserId = 'anonymous'
  try {
    const session = await requireSession(req)
    if (!session.ok) return session.response
    sessionUserId = session.userId

    // 限流：一次执行会按节点数链式调用 LLM（单个工作流可达数十次模型调用），
    // 不限流等于给每个用户一张无限额的模型账单。
    const limited = await rateLimit(`workflow-run:${session.userId}`, { max: 10, windowMs: 60_000 })
    if (limited) return limited

    const quotaGate = await enforceUsageQuota(session)
    if (!quotaGate.ok) return quotaGate.response

    const parsed = await readJsonBody<Record<string, unknown>>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { nodes = [], edges = [], input = '', workflowName = '未命名工作流', workflowId } = body as {
      nodes: RunNode[]
      edges: RunEdge[]
      input: string
      workflowName: string
      workflowId?: string
    }

    if (!Array.isArray(nodes) || !Array.isArray(edges) || !nodes.length) {
      return NextResponse.json({ error: '工作流节点与边格式错误' }, { status: 400 })
    }
    if (nodes.length > 30 || edges.length > 100) {
      return NextResponse.json({ error: '单次执行最多支持 30 个节点与 100 条边' }, { status: 400 })
    }
    if (typeof input !== 'string' || input.length > 20_000 || typeof workflowName !== 'string' || workflowName.length > 120) {
      return NextResponse.json({ error: '输入或工作流名称不合法' }, { status: 400 })
    }
    if (workflowId !== undefined && (typeof workflowId !== 'string' || workflowId.length > 128)) {
      return NextResponse.json({ error: 'workflowId 不合法' }, { status: 400 })
    }
    if (!nodes.every((node) => node && typeof node === 'object' && typeof node.id === 'string' && node.id.length <= 128 &&
        typeof node.agentId === 'string' && node.agentId.length <= 128 &&
        typeof node.agentName === 'string' && node.agentName.length <= 128 &&
        typeof node.agentType === 'string' && node.agentType.length <= 64) ||
      !edges.every((edge) => edge && typeof edge === 'object' && typeof edge.from === 'string' &&
        typeof edge.to === 'string' && edge.from.length <= 128 && edge.to.length <= 128)) {
      return NextResponse.json({ error: '工作流节点与边字段不合法' }, { status: 400 })
    }

    if (workflowId) {
      const workflow = await db.workflow.findUnique({ where: { id: workflowId }, select: { createdBy: true } })
      if (!workflow || (session.role !== 'admin' && workflow.createdBy !== session.userId && workflow.createdBy !== '')) {
        return NextResponse.json({ error: '无权执行该工作流' }, { status: 403 })
      }
    }

    // 查询所有节点对应的智能体配置
    const agentIds = Array.from(new Set(nodes.map((n) => n.agentId)))
    const agents = await db.agent.findMany({
      where: {
        id: { in: agentIds },
        ...(session.role === 'admin'
          ? {}
          : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }),
      },
    })
    if (agents.length !== agentIds.length) {
      return NextResponse.json({ error: '工作流包含不可访问的智能体' }, { status: 404 })
    }
    const agentMap = new Map(agents.map((a) => [a.id, a]))

    const order = topoSort(nodes, edges)
    const outputs = new Map<string, string>()
    const steps: Array<{
      nodeId: string
      agentName: string
      agentType: string
      input: string
      output: string
      status: 'success' | 'failed' | 'skipped'
      duration: number
      tokens: number
      error?: string
    }> = []

    let totalTokens = 0
    let totalDuration = 0
    const startTime = Date.now()

    for (let i = 0; i < order.length; i++) {
      const node = order[i]
      const agent = agentMap.get(node.agentId) as any

      if (!agent) {
        steps.push({
          nodeId: node.id,
          agentName: node.agentName,
          agentType: node.agentType,
          input: '',
          output: '',
          status: 'skipped',
          duration: 0,
          tokens: 0,
          error: '智能体不存在',
        })
        continue
      }

      // 构建输入：上游节点输出拼接 + 初始输入
      const upstreamEdges = edges.filter((e) => e.to === node.id)
      const upstreamOutputs = upstreamEdges
        .map((e) => outputs.get(e.from))
        .filter((o): o is string => typeof o === 'string' && o.length > 0)

      let nodeInput = ''
      if (i === 0 || upstreamOutputs.length === 0) {
        // 起始节点使用用户输入
        nodeInput = input || '请开始处理。'
      } else {
        // 后续节点使用上游输出
        nodeInput = upstreamOutputs.length === 1
          ? upstreamOutputs[0]
          : upstreamOutputs.map((o, idx) => `【输入 ${idx + 1}】\n${o}`).join('\n\n')
      }

      const nodeStart = Date.now()
      try {
        // 构建消息
        const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
          { role: 'system', content: agent.systemPrompt || `你是${agent.name}，一个${agent.type}类型的智能助手。` },
          { role: 'user', content: nodeInput },
        ]

        const reply = await chatCompletion(messages, {
          model: await resolveModel(agent.model),
          temperature: node.config?.temperature ?? agent.temperature,
        })

        const duration = Date.now() - nodeStart
        const tokens = reply.totalTokens || Math.ceil((nodeInput.length + reply.content.length) / 3)
        totalTokens += tokens
        totalDuration += duration
        outputs.set(node.id, reply.content)

        steps.push({
          nodeId: node.id,
          agentName: node.agentName,
          agentType: node.agentType,
          input: nodeInput.slice(0, 500),
          output: reply.content,
          status: 'success',
          duration,
          tokens,
        })
      } catch (e) {
        const duration = Date.now() - nodeStart
        logger.warn('工作流节点执行失败', { workflowId, nodeId: node.id, error: e instanceof Error ? e.message : String(e) })
        const errMsg = '模型调用失败'
        outputs.set(node.id, `[执行失败: ${errMsg}]`)

        steps.push({
          nodeId: node.id,
          agentName: node.agentName,
          agentType: node.agentType,
          input: nodeInput.slice(0, 500),
          output: '',
          status: 'failed',
          duration,
          tokens: 0,
          error: errMsg,
        })
      }
    }

    const finalOutput = outputs.get(order[order.length - 1]?.id || '') || ''
    const success = steps.every((s) => s.status === 'success')
    const totalDurationMs = Date.now() - startTime
    const successSteps = steps.filter((s) => s.status === 'success').length
    const failedSteps = steps.filter((s) => s.status === 'failed').length

    // 记录执行历史
    try {
      await db.workflowRun.create({
        data: {
          workflowId: workflowId || null,
          createdBy: session.userId,
          workflowName,
          input: input.slice(0, 2000),
          finalOutput: finalOutput.slice(0, 10000),
          steps: JSON.stringify(steps),
          success,
          totalSteps: steps.length,
          successSteps,
          failedSteps,
          totalTokens,
          totalDuration: totalDurationMs,
          nodeCount: nodes.length,
          edgeCount: edges.length,
        },
      })
    } catch (e) {
      console.error('Failed to record workflow run:', e)
    }

    return NextResponse.json({
      success,
      workflowName,
      steps,
      finalOutput,
      summary: {
        totalSteps: steps.length,
        successSteps,
        failedSteps,
        totalTokens,
        totalDuration: totalDurationMs,
        avgDuration: steps.length ? Math.round(totalDuration / steps.length) : 0,
      },
    })
  } catch (e) {
    logger.error('Workflow run error', { userId: sessionUserId, error: e instanceof Error ? e.message : String(e) })
    return NextResponse.json({ error: '工作流执行失败' }, { status: 500 })
  }
}
