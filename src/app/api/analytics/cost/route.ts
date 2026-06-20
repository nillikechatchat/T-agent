import { NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { getModelInfo } from '@/lib/models'

export const dynamic = 'force-dynamic'

// 模型成本估算：按模型定价计算花费（单位：元，按每百万 token 计价）
export async function GET() {
  const runs = await db.agentRun.findMany({
    orderBy: { createdAt: 'desc' },
    take: 1000,
    select: { model: true, tokensUsed: true, status: true, createdAt: true, duration: true },
  })

  // 按模型聚合成本
  const modelCostMap = new Map<string, { model: string; inputTokens: number; outputTokens: number; cost: number; runs: number; pricing: { input: number; output: number } }>()

  for (const r of runs) {
    const modelKey = r.model || 'glm-4.6'
    const info = getModelInfo(modelKey)
    const pricing = info?.pricing || { input: 0, output: 0 }

    if (!modelCostMap.has(modelKey)) {
      modelCostMap.set(modelKey, { model: modelKey, inputTokens: 0, outputTokens: 0, cost: 0, runs: 0, pricing })
    }
    const m = modelCostMap.get(modelKey)!
    m.runs++
    // 粗略估算：输入/输出 token 各占 50%
    const inputTokens = Math.round(r.tokensUsed * 0.4)
    const outputTokens = r.tokensUsed - inputTokens
    m.inputTokens += inputTokens
    m.outputTokens += outputTokens
    // 成本 = inputTokens/1M * inputPrice + outputTokens/1M * outputPrice
    m.cost += (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output
  }

  const costByModel = Array.from(modelCostMap.values()).map((m) => ({
    ...m,
    cost: Math.round(m.cost * 1000) / 1000, // 保留 3 位小数
    avgCostPerRun: m.runs ? Math.round((m.cost / m.runs) * 10000) / 10000 : 0,
  })).sort((a, b) => b.cost - a.cost)

  const totalCost = costByModel.reduce((s, m) => s + m.cost, 0)

  // 按天计算成本趋势（近 14 天）
  const now = Date.now()
  const dailyCost: Array<{ date: string; cost: number; tokens: number }> = []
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
    for (const r of dayRuns) {
      const info = getModelInfo(r.model || 'glm-4.6')
      const pricing = info?.pricing || { input: 0, output: 0 }
      const inputTokens = Math.round(r.tokensUsed * 0.4)
      const outputTokens = r.tokensUsed - inputTokens
      dayCost += (inputTokens / 1_000_000) * pricing.input + (outputTokens / 1_000_000) * pricing.output
      dayTokens += r.tokensUsed
    }
    dailyCost.push({
      date: `${day.getMonth() + 1}/${day.getDate()}`,
      cost: Math.round(dayCost * 1000) / 1000,
      tokens: dayTokens,
    })
  }

  // 月度预估（基于近 14 天日均）
  const dailyAvgCost = totalCost / 14
  const monthlyEst = Math.round(dailyAvgCost * 30 * 100) / 100

  return NextResponse.json({
    costByModel,
    dailyCost,
    totalCost: Math.round(totalCost * 1000) / 1000,
    monthlyEst,
    dailyAvgCost: Math.round(dailyAvgCost * 100) / 100,
    freeModels: costByModel.filter((m) => m.pricing.input === 0 && m.pricing.output === 0).length,
    paidModels: costByModel.filter((m) => m.pricing.input > 0 || m.pricing.output > 0).length,
  })
}
