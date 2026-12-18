import { NextResponse, type NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { getModelPricing, calculateCost } from '@/lib/models'
import { FALLBACK_MODEL } from '@/lib/constants'
import { requireSession } from '@/lib/session-guard'
import { withApiMetrics } from '@/lib/api-response-metrics'

export const dynamic = 'force-dynamic'

// 模型成本估算：优先使用 AgentRun.inputTokens/outputTokens，旧数据回退 40/60 估算
// 价格来源：getModelPricing（DB + 自定义服务商）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  const visibleScope = session.role === 'admin'
    ? {}
    : { OR: [{ createdBy: session.userId }, { createdBy: '' }] }
  const ownedAgentIds = session.role === 'admin'
    ? null
    : (await db.agent.findMany({ where: visibleScope, select: { id: true } })).map((agent) => agent.id)
  const runs = await db.agentRun.findMany({
    where: ownedAgentIds ? { agentId: { in: ownedAgentIds } } : {},
    orderBy: { createdAt: 'desc' },
    take: 1000,
    select: {
      model: true,
      tokensUsed: true,
      inputTokens: true,
      outputTokens: true,
      cost: true,
      status: true,
      createdAt: true,
      duration: true,
    },
  })

  const pricingByModel = new Map<string, Awaited<ReturnType<typeof getModelPricing>>>()
  const pricingRequests = new Map<string, ReturnType<typeof getModelPricing>>()

  function getPricing(modelKey: string) {
    if (pricingByModel.has(modelKey)) return Promise.resolve(pricingByModel.get(modelKey))
    const pending = pricingRequests.get(modelKey)
    if (pending) return pending
    const request = getModelPricing(modelKey).then((pricing) => {
      pricingByModel.set(modelKey, pricing)
      return pricing
    }).finally(() => pricingRequests.delete(modelKey))
    pricingRequests.set(modelKey, request)
    return request
  }

  // 解析单次运行的实际 token 数：优先用存储值，旧数据回退 40/60 估算
  function resolveTokens(r: { tokensUsed: number; inputTokens: number; outputTokens: number }) {
    if (r.inputTokens > 0 || r.outputTokens > 0) {
      return { inputTokens: r.inputTokens, outputTokens: r.outputTokens, estimated: false }
    }
    // 旧数据回退：40% 输入 / 60% 输出
    const inputTokens = Math.round(r.tokensUsed * 0.4)
    const outputTokens = r.tokensUsed - inputTokens
    return { inputTokens, outputTokens, estimated: true }
  }

  // 按模型聚合成本
  const modelCostMap = new Map<string, {
    model: string
    inputTokens: number
    outputTokens: number
    cost: number
    runs: number
    pricing: { input: number; output: number }
    priceSource: 'db' | 'builtin' | 'unknown'
    estimatedRuns: number // 使用 40/60 估算的运行次数
  }>()

  const runPricing = await Promise.all(
    runs.map((run) => getPricing(run.model || FALLBACK_MODEL))
  )

  for (const [runIndex, r] of runs.entries()) {
    const modelKey = r.model || FALLBACK_MODEL
    const pricing = runPricing[runIndex]
    const priceInput = pricing?.input ?? 0
    const priceOutput = pricing?.output ?? 0
    const priceSource = pricing?.source ?? 'unknown'

    if (!modelCostMap.has(modelKey)) {
      modelCostMap.set(modelKey, {
        model: modelKey,
        inputTokens: 0,
        outputTokens: 0,
        cost: 0,
        runs: 0,
        pricing: { input: priceInput, output: priceOutput },
        priceSource,
        estimatedRuns: 0,
      })
    }
    const m = modelCostMap.get(modelKey)!
    m.runs++

    const { inputTokens, outputTokens, estimated } = resolveTokens(r)
    m.inputTokens += inputTokens
    m.outputTokens += outputTokens
    if (estimated) m.estimatedRuns++

    // 成本 = inputTokens/1M * inputPrice + outputTokens/1M * outputPrice
    m.cost += calculateCost(inputTokens, outputTokens, priceInput, priceOutput)
  }

  const costByModel = Array.from(modelCostMap.values()).map((m) => ({
    ...m,
    cost: Math.round(m.cost * 1000) / 1000, // 保留 3 位小数
    avgCostPerRun: m.runs ? Math.round((m.cost / m.runs) * 10000) / 10000 : 0,
  })).sort((a, b) => b.cost - a.cost)

  const totalCost = costByModel.reduce((s, m) => s + m.cost, 0)
  const totalInputTokens = costByModel.reduce((s, m) => s + m.inputTokens, 0)
  const totalOutputTokens = costByModel.reduce((s, m) => s + m.outputTokens, 0)

  // 按天计算成本趋势（近 14 天）
  const now = Date.now()
  const dailyCost: Array<{ date: string; cost: number; tokens: number; inputTokens: number; outputTokens: number }> = []
  for (let d = 13; d >= 0; d--) {
    const day = new Date(now - d * 86400000)
    const dayStart = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime()
    const dayEnd = dayStart + 86400000
    const dayRuns = runs.filter((r) => {
      const t = r.createdAt.getTime()
      return t >= dayStart && t < dayEnd
    })
    let dayCost = 0
    let dayTokens = 0
    let dayInputTokens = 0
    let dayOutputTokens = 0
    for (const r of dayRuns) {
      const pricing = await getPricing(r.model || FALLBACK_MODEL)
      const priceInput = pricing?.input ?? 0
      const priceOutput = pricing?.output ?? 0
      const { inputTokens, outputTokens } = resolveTokens(r)
      dayCost += calculateCost(inputTokens, outputTokens, priceInput, priceOutput)
      dayTokens += r.tokensUsed
      dayInputTokens += inputTokens
      dayOutputTokens += outputTokens
    }
    dailyCost.push({
      date: `${day.getMonth() + 1}/${day.getDate()}`,
      cost: Math.round(dayCost * 1000) / 1000,
      tokens: dayTokens,
      inputTokens: dayInputTokens,
      outputTokens: dayOutputTokens,
    })
  }

  // 月度预估（基于近 14 天日均）
  const dailyAvgCost = totalCost / 14
  const monthlyEst = Math.round(dailyAvgCost * 30 * 100) / 100

  return withApiMetrics(req, NextResponse.json({
    costByModel,
    dailyCost,
    totalCost: Math.round(totalCost * 1000) / 1000,
    totalInputTokens,
    totalOutputTokens,
    monthlyEst,
    dailyAvgCost: Math.round(dailyAvgCost * 100) / 100,
    freeModels: costByModel.filter((m) => m.pricing.input === 0 && m.pricing.output === 0).length,
    paidModels: costByModel.filter((m) => m.pricing.input > 0 || m.pricing.output > 0).length,
    currency: 'CNY',
  }))
}
