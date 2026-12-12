import { db } from '@/lib/db'
import { decryptApiKey } from '@/lib/crypto'
import {
  selectOptimalRouteWithMoonBit,
  type MoonBitRouteCandidateMetrics,
  type MoonBitRouteCandidateScore,
} from '@/lib/constraint/moonbit-runtime'
import { createNamedLogger } from '@/lib/logger'
import type { TaskType, ModelRouteData } from '@/lib/protocol-stack/types'
import { getProviderModels } from '@/lib/protocol-stack/provider-registry'

const logger = createNamedLogger('route-engine')

export type LoadBalanceStrategy =
  | 'weighted_score'
  | 'latency_first'
  | 'cost_first'
  | 'round_robin'

export interface ResolvedProviderEndpoint {
  routeId: string
  providerId: string
  providerName: string
  baseUrl: string
  apiKey: string
  modelId: string
  taskType: TaskType
  score: number
  healthy: boolean
  reason: string
  inputPricePerMillion: number
  outputPricePerMillion: number
}

export function inferTaskTypeFromMessages(
  messages: Array<{ role: string; content: string }>
): TaskType {
  const lastUser = [...messages]
    .reverse()
    .find((m) => m.role === 'user')?.content || ''
  const text = lastUser.toLowerCase()
  if (
    /代码|函数|重构|报错|调试|bug|typescript|python|rust|moonbit|sql|api|接口|class|function/.test(
      text
    )
  ) {
    return 'code'
  }
  if (/调研|搜索|文献|论文|对比|趋势|research|arxiv|news|报告/.test(text)) {
    return 'research'
  }
  if (/数据分析|统计|指标|图表|转化率|销量|财报|analysis|metric/.test(text)) {
    return 'analysis'
  }
  if (/文案|故事|创意|润色|诗歌|剧本|写作|creative/.test(text)) {
    return 'creative'
  }
  return 'general'
}

export async function getRoutingStrategy(): Promise<LoadBalanceStrategy> {
  try {
    const setting = await db.setting?.findUnique({
      where: { key: 'routing.strategy' },
    })
    const val = setting?.value as LoadBalanceStrategy | undefined
    if (
      val &&
      ['weighted_score', 'latency_first', 'cost_first', 'round_robin'].includes(
        val
      )
    ) {
      return val
    }
  } catch {
    // ignore when setting table is mocked in unit tests
  }
  return 'weighted_score'
}

export async function addRoute(data: ModelRouteData) {
  return db.modelRoute.create({
    data: {
      name: data.name,
      taskType: data.taskType,
      providerId: data.providerId,
      modelName: data.modelName,
      priority: data.priority,
      maxTokens: data.maxTokens,
      temperature: data.temperature,
    },
  })
}

export async function updateRoute(id: string, data: Partial<ModelRouteData>) {
  return db.modelRoute.update({
    where: { id },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.taskType !== undefined && { taskType: data.taskType }),
      ...(data.providerId !== undefined && { providerId: data.providerId }),
      ...(data.modelName !== undefined && { modelName: data.modelName }),
      ...(data.priority !== undefined && { priority: data.priority }),
      ...(data.maxTokens !== undefined && { maxTokens: data.maxTokens }),
      ...(data.temperature !== undefined && { temperature: data.temperature }),
    },
  })
}

export async function deleteRoute(id: string) {
  return db.modelRoute.delete({ where: { id } })
}

export async function listRoutes(taskType?: TaskType) {
  return db.modelRoute.findMany({
    where: { enabled: true, ...(taskType ? { taskType } : {}) },
    orderBy: { priority: 'desc' },
  })
}

export async function resolveRoute(taskType: TaskType = 'general'): Promise<{ providerId: string; modelName: string; maxTokens: number; temperature: number } | null> {
  // Find the highest priority route for this task type
  const route = await db.modelRoute.findFirst({
    where: { taskType, enabled: true },
    orderBy: { priority: 'desc' },
  })
  if (route) {
    return {
      providerId: route.providerId,
      modelName: route.modelName,
      maxTokens: route.maxTokens,
      temperature: route.temperature,
    }
  }
  // Fallback: try 'general' task type
  if (taskType !== 'general') {
    const fallback = await db.modelRoute.findFirst({
      where: { taskType: 'general', enabled: true },
      orderBy: { priority: 'desc' },
    })
    if (fallback) {
      return {
        providerId: fallback.providerId,
        modelName: fallback.modelName,
        maxTokens: fallback.maxTokens,
        temperature: fallback.temperature,
      }
    }
  }
  return null
}

export async function getRouteConfig(taskType: TaskType = 'general') {
  const route = await resolveRoute(taskType)
  if (!route) return null
  const provider = await db.modelProvider.findFirst({ where: { id: route.providerId, status: 'active' } })
  if (!provider) return null
  return {
    providerId: route.providerId,
    providerName: provider.name,
    providerType: provider.type,
    baseUrl: provider.baseUrl,
    apiKey: provider.apiKeyEnc,
    modelName: route.modelName,
    maxTokens: route.maxTokens,
    temperature: route.temperature,
  }
}

/**
 * 基于 MoonBit 确定性评分器的智能路由与负载均衡解析器
 */
export async function resolveSmartRouteCandidates(options: {
  requestedModel?: string
  taskType?: TaskType
  strategy?: LoadBalanceStrategy
}): Promise<{
  strategy: LoadBalanceStrategy
  taskType: TaskType
  candidates: ResolvedProviderEndpoint[]
}> {
  const taskType = options.taskType || 'general'
  const strategy = options.strategy || (await getRoutingStrategy())
  const requested = (options.requestedModel || '').trim()

  const customProviders =
    (await db.customProvider?.findMany({ where: { enabled: true } })) || []
  const activeProviders = customProviders.filter((p) => Boolean(p.apiKey))
  if (activeProviders.length === 0) {
    return { strategy, taskType, candidates: [] }
  }

  const providerMap = new Map(activeProviders.map((p) => [p.id, p]))

  const [explicitRoutes, recentLogs] = await Promise.all([
    db.modelRoute?.findMany({ where: { enabled: true } }).catch(() => []) ?? [],
    db.modelCallLog
      ?.findMany({
        orderBy: { createdAt: 'desc' },
        take: 300,
      })
      .catch(() => []) ?? [],
  ])

  const statsByKey = new Map<
    string,
    {
      calls: number
      successes: number
      latencySum: number
      consecutiveFailures: number
    }
  >()

  for (const log of recentLogs) {
    const key = `${log.providerId}::${log.modelName}`
    let stat = statsByKey.get(key)
    if (!stat) {
      stat = {
        calls: 0,
        successes: 0,
        latencySum: 0,
        consecutiveFailures: 0,
      }
      statsByKey.set(key, stat)
    }
    if (stat.calls === stat.consecutiveFailures && !log.success) {
      stat.consecutiveFailures++
    }
    stat.calls++
    if (log.success) stat.successes++
    if (log.latencyMs > 0) stat.latencySum += log.latencyMs
  }

  type RawEndpoint = {
    id: string
    providerId: string
    providerName: string
    baseUrl: string
    apiKey: string
    modelId: string
    taskType: TaskType
    priority: number
    inputPrice: number
    outputPrice: number
  }

  const pool: RawEndpoint[] = []
  const explicitKeySet = new Set<string>()

  for (const r of explicitRoutes) {
    const cp = providerMap.get(r.providerId)
    if (!cp) continue
    let inputPrice = 0
    let outputPrice = 0
    try {
      const models = JSON.parse(cp.models || '[]') as Array<{
        id: string
        inputPrice?: number
        outputPrice?: number
      }>
      const matched = models.find((m) => m.id === r.modelName)
      if (matched) {
        inputPrice = matched.inputPrice ?? 0
        outputPrice = matched.outputPrice ?? 0
      }
    } catch {}

    const key = `${cp.id}::${r.modelName}`
    explicitKeySet.add(key)
    pool.push({
      id: r.id,
      providerId: cp.id,
      providerName: cp.name,
      baseUrl: cp.baseUrl,
      apiKey: decryptApiKey(cp.apiKey),
      modelId: r.modelName,
      taskType: (r.taskType as TaskType) || 'general',
      priority: r.priority || 60,
      inputPrice,
      outputPrice,
    })
  }

  for (const cp of activeProviders) {
    try {
      const models = JSON.parse(cp.models || '[]') as Array<{
        id: string
        name?: string
        inputPrice?: number
        outputPrice?: number
      }>
      for (const m of models) {
        if (!m.id) continue
        const key = `${cp.id}::${m.id}`
        if (explicitKeySet.has(key)) continue
        const inferredTask: TaskType = /coder|code/i.test(m.id)
          ? 'code'
          : /reasoner|r1|o1|o3/i.test(m.id)
            ? 'analysis'
            : 'general'
        pool.push({
          id: `auto:${cp.id}:${m.id}`,
          providerId: cp.id,
          providerName: cp.name,
          baseUrl: cp.baseUrl,
          apiKey: decryptApiKey(cp.apiKey),
          modelId: m.id,
          taskType: inferredTask,
          priority: 50,
          inputPrice: m.inputPrice ?? 0,
          outputPrice: m.outputPrice ?? 0,
        })
      }
    } catch {}
  }

  let filteredPool = pool
  if (requested && !requested.startsWith('route:')) {
    if (requested.startsWith('custom:')) {
      const rest = requested.slice(7)
      const colonIdx = rest.indexOf(':')
      const targetProviderId = colonIdx !== -1 ? rest.slice(0, colonIdx) : ''
      const targetModelId = colonIdx !== -1 ? rest.slice(colonIdx + 1) : ''
      const exactAndFailover = pool
        .filter(
          (item) =>
            (item.providerId === targetProviderId &&
              item.modelId === targetModelId) ||
            item.modelId === targetModelId
        )
        .map((item) =>
          item.providerId === targetProviderId && item.modelId === targetModelId
            ? { ...item, priority: 100 }
            : { ...item, priority: Math.min(item.priority, 65) }
        )
      if (exactAndFailover.length > 0) {
        filteredPool = exactAndFailover
      } else {
        return { strategy, taskType, candidates: [] }
      }
    } else {
      const byModelId = pool.filter((item) => item.modelId === requested)
      if (byModelId.length > 0) {
        filteredPool = byModelId
      } else {
        return { strategy, taskType, candidates: [] }
      }
    }
  } else if (requested.startsWith('route:')) {
    const routeTask = requested.slice(6) as TaskType | 'auto'
    const effectiveTask =
      routeTask && routeTask !== 'auto' ? routeTask : taskType
    const taskMatched = pool.filter(
      (item) => item.taskType === effectiveTask || item.taskType === 'general'
    )
    if (taskMatched.length > 0) {
      filteredPool = taskMatched
    }
  }

  const metricsInput: MoonBitRouteCandidateMetrics[] = filteredPool.map(
    (item) => {
      const key = `${item.providerId}::${item.modelId}`
      const stat = statsByKey.get(key)
      const calls = stat?.calls ?? 0
      const successRate = calls > 0 ? stat!.successes / calls : 1.0
      const avgLatencyMs = calls > 0 ? stat!.latencySum / calls : 450
      const consecutiveFailures = stat?.consecutiveFailures ?? 0
      const costPer1kTokens = (item.inputPrice + item.outputPrice) / 2 / 1000
      return {
        id: item.id,
        providerId: item.providerId,
        modelName: item.modelId,
        taskType: item.taskType,
        priority: item.priority,
        recentCalls: calls,
        successRate,
        avgLatencyMs,
        consecutiveFailures,
        costPer1kTokens,
        enabled: true,
      }
    }
  )

  const selection = selectOptimalRouteWithMoonBit(
    metricsInput,
    strategy,
    taskType
  )
  const rawById = new Map(filteredPool.map((item) => [item.id, item]))

  const rankedCandidates: ResolvedProviderEndpoint[] = selection.ranked
    .map((scored: MoonBitRouteCandidateScore) => {
      const raw = rawById.get(scored.id)
      if (!raw) return null
      return {
        routeId: raw.id,
        providerId: raw.providerId,
        providerName: raw.providerName,
        baseUrl: raw.baseUrl,
        apiKey: raw.apiKey,
        modelId: raw.modelId,
        taskType: raw.taskType,
        score: scored.score,
        healthy: scored.healthy,
        reason: scored.reason,
        inputPricePerMillion: raw.inputPrice,
        outputPricePerMillion: raw.outputPrice,
      }
    })
    .filter((item): item is ResolvedProviderEndpoint => item !== null)

  return {
    strategy,
    taskType,
    candidates: rankedCandidates,
  }
}

export async function getRoutingLoadAnalytics(days = 14) {
  const since = new Date(Date.now() - days * 86_400_000)
  const [strategy, customProviders, explicitRoutes, callLogs, agentRuns] =
    await Promise.all([
      getRoutingStrategy(),
      db.customProvider.findMany({ orderBy: { createdAt: 'desc' } }),
      db.modelRoute.findMany({ orderBy: { priority: 'desc' } }),
      db.modelCallLog.findMany({
        where: { createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
      db.agentRun.findMany({
        where: { createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
    ])

  const providerNameMap = new Map(customProviders.map((p) => [p.id, p.name]))

  type UnifiedCall = {
    providerId: string
    providerName: string
    modelName: string
    taskType: string
    inputTokens: number
    outputTokens: number
    latencyMs: number
    cost: number
    success: boolean
    createdAt: Date
  }

  const unifiedCalls: UnifiedCall[] = []
  for (const log of callLogs) {
    unifiedCalls.push({
      providerId: log.providerId,
      providerName:
        providerNameMap.get(log.providerId) || log.providerId || '默认服务商',
      modelName: log.modelName,
      taskType: log.taskType || 'general',
      inputTokens: log.inputTokens,
      outputTokens: log.outputTokens,
      latencyMs: log.latencyMs,
      cost: log.costUsd,
      success: log.success,
      createdAt: log.createdAt,
    })
  }

  if (unifiedCalls.length === 0 && agentRuns.length > 0) {
    for (const run of agentRuns) {
      const rawModel = run.model || 'default'
      let providerId = 'default'
      let modelName = rawModel
      if (rawModel.startsWith('custom:')) {
        const parts = rawModel.slice(7).split(':')
        providerId = parts[0] || 'default'
        modelName = parts.slice(1).join(':') || rawModel
      }
      unifiedCalls.push({
        providerId,
        providerName: providerNameMap.get(providerId) || '自定义服务商',
        modelName,
        taskType: 'general',
        inputTokens: run.inputTokens || Math.round(run.tokensUsed * 0.4),
        outputTokens: run.outputTokens || Math.round(run.tokensUsed * 0.6),
        latencyMs: run.duration,
        cost: run.cost,
        success: run.status === 'success',
        createdAt: run.createdAt,
      })
    }
  }

  const totalCalls = unifiedCalls.length
  const nodeMap = new Map<
    string,
    {
      providerId: string
      providerName: string
      modelName: string
      calls: number
      successes: number
      failed: number
      inputTokens: number
      outputTokens: number
      totalTokens: number
      cost: number
      latencies: number[]
      consecutiveFailures: number
    }
  >()

  for (const call of unifiedCalls) {
    const key = `${call.providerId}::${call.modelName}`
    let node = nodeMap.get(key)
    if (!node) {
      node = {
        providerId: call.providerId,
        providerName: call.providerName,
        modelName: call.modelName,
        calls: 0,
        successes: 0,
        failed: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        cost: 0,
        latencies: [],
        consecutiveFailures: 0,
      }
      nodeMap.set(key, node)
    }
    if (node.calls === node.consecutiveFailures && !call.success) {
      node.consecutiveFailures++
    }
    node.calls++
    if (call.success) node.successes++
    else node.failed++
    node.inputTokens += call.inputTokens
    node.outputTokens += call.outputTokens
    node.totalTokens += call.inputTokens + call.outputTokens
    node.cost += call.cost
    if (call.latencyMs > 0) node.latencies.push(call.latencyMs)
  }

  for (const cp of customProviders) {
    if (!cp.enabled) continue
    try {
      const models = JSON.parse(cp.models || '[]') as Array<{ id: string }>
      for (const m of models) {
        if (!m.id) continue
        const key = `${cp.id}::${m.id}`
        if (!nodeMap.has(key)) {
          nodeMap.set(key, {
            providerId: cp.id,
            providerName: cp.name,
            modelName: m.id,
            calls: 0,
            successes: 0,
            failed: 0,
            inputTokens: 0,
            outputTokens: 0,
            totalTokens: 0,
            cost: 0,
            latencies: [],
            consecutiveFailures: 0,
          })
        }
      }
    } catch {}
  }

  const nodes = Array.from(nodeMap.values())
    .map((n) => {
      const sortedLat = [...n.latencies].sort((a, b) => a - b)
      const avgLatencyMs =
        sortedLat.length > 0
          ? Math.round(
              sortedLat.reduce((sum, v) => sum + v, 0) / sortedLat.length
            )
          : 0
      const p95LatencyMs =
        sortedLat.length > 0
          ? sortedLat[
              Math.min(
                sortedLat.length - 1,
                Math.floor(sortedLat.length * 0.95)
              )
            ]
          : 0
      const successRate =
        n.calls > 0 ? Math.round((n.successes / n.calls) * 1000) / 10 : 100
      const loadShare =
        totalCalls > 0 ? Math.round((n.calls / totalCalls) * 1000) / 10 : 0
      const healthy = n.consecutiveFailures < 3 && successRate >= 30
      return {
        providerId: n.providerId,
        providerName: n.providerName,
        modelName: n.modelName,
        calls: n.calls,
        successes: n.successes,
        failed: n.failed,
        successRate,
        loadShare,
        avgLatencyMs,
        p95LatencyMs,
        inputTokens: n.inputTokens,
        outputTokens: n.outputTokens,
        totalTokens: n.totalTokens,
        cost: Math.round(n.cost * 10000) / 10000,
        healthy,
        status: healthy ? ('healthy' as const) : ('degraded' as const),
      }
    })
    .sort((a, b) => b.calls - a.calls)

  const providerSummaryMap = new Map<
    string,
    {
      providerId: string
      providerName: string
      calls: number
      totalTokens: number
      cost: number
      avgLatencyMs: number
      latencyCount: number
      successRate: number
      successes: number
    }
  >()

  for (const n of nodes) {
    let p = providerSummaryMap.get(n.providerId)
    if (!p) {
      p = {
        providerId: n.providerId,
        providerName: n.providerName,
        calls: 0,
        totalTokens: 0,
        cost: 0,
        avgLatencyMs: 0,
        latencyCount: 0,
        successRate: 100,
        successes: 0,
      }
      providerSummaryMap.set(n.providerId, p)
    }
    p.calls += n.calls
    p.successes += n.successes
    p.totalTokens += n.totalTokens
    p.cost += n.cost
    if (n.avgLatencyMs > 0 && n.calls > 0) {
      p.avgLatencyMs += n.avgLatencyMs * n.calls
      p.latencyCount += n.calls
    }
  }

  const byProvider = Array.from(providerSummaryMap.values())
    .map((p) => ({
      providerId: p.providerId,
      providerName: p.providerName,
      calls: p.calls,
      loadShare:
        totalCalls > 0 ? Math.round((p.calls / totalCalls) * 1000) / 10 : 0,
      totalTokens: p.totalTokens,
      cost: Math.round(p.cost * 10000) / 10000,
      avgLatencyMs:
        p.latencyCount > 0 ? Math.round(p.avgLatencyMs / p.latencyCount) : 0,
      successRate:
        p.calls > 0 ? Math.round((p.successes / p.calls) * 1000) / 10 : 100,
    }))
    .sort((a, b) => b.calls - a.calls)

  const taskMap = new Map<
    string,
    { taskType: string; calls: number; tokens: number; cost: number }
  >()
  for (const call of unifiedCalls) {
    const key = call.taskType || 'general'
    const item = taskMap.get(key) || {
      taskType: key,
      calls: 0,
      tokens: 0,
      cost: 0,
    }
    item.calls++
    item.tokens += call.inputTokens + call.outputTokens
    item.cost += call.cost
    taskMap.set(key, item)
  }
  const byTaskType = Array.from(taskMap.values()).map((t) => ({
    ...t,
    cost: Math.round(t.cost * 10000) / 10000,
    share: totalCalls > 0 ? Math.round((t.calls / totalCalls) * 1000) / 10 : 0,
  }))

  return {
    strategy,
    totalCalls,
    activeRouteRules: explicitRoutes.filter((r) => r.enabled).length,
    routes: explicitRoutes,
    nodes,
    byProvider,
    byTaskType,
  }
}
