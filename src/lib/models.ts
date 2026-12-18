// ====================================================
// 模型类型与价格工具（精简版）
// 架构已统一为自定义 OpenAI 兼容服务商，不再维护内置厂商模型数据
// 自定义服务商的 models JSON 中每个模型的结构参考 ModelInfo 接口
// ====================================================

export interface ModelInfo {
  id: string
  name: string
  providerLabel: string
  description: string
  contextWindow: number
  maxOutput: number
  capabilities: string[]
  temperatureRange: [number, number]
  pricing: { input: number; output: number }
  badge?: 'new' | 'hot' | 'fast' | 'reasoning' | 'vision'
  available: boolean
  notes?: string
}

export interface ModelPricingInfo {
  input: number
  output: number
  currency: string
  source: 'db'
}

const PRICING_CACHE_TTL_MS = 60_000

type PricingCacheEntry = {
  value: ModelPricingInfo | null
  expiresAt: number
}

type PricingLookupResult = {
  value: ModelPricingInfo | null
  databaseAvailable: boolean
}

const pricingInflight = new Map<string, Promise<PricingLookupResult>>()

const globalForPricing = globalThis as unknown as {
  __tagentModelPricingCache?: Map<string, PricingCacheEntry>
}

const pricingCache = globalForPricing.__tagentModelPricingCache ?? new Map<string, PricingCacheEntry>()
globalForPricing.__tagentModelPricingCache = pricingCache

export function invalidateModelPricingCache(modelKey?: string): void {
  if (modelKey) {
    pricingCache.delete(modelKey)
    pricingInflight.delete(modelKey)
  } else {
    pricingCache.clear()
    pricingInflight.clear()
  }
}

export function resetModelPricingCacheForTests(): void {
  invalidateModelPricingCache()
}

export const BADGE_STYLES: Record<string, { label: string; className: string }> = {
  new: { label: 'NEW', className: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  hot: { label: '热门', className: 'bg-rose-500/15 text-rose-600 dark:text-rose-400' },
  fast: { label: '极速', className: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400' },
  reasoning: { label: '推理', className: 'bg-violet-500/15 text-violet-600 dark:text-violet-400' },
  vision: { label: '视觉', className: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
}

export function formatPricing(p: { input: number; output: number }): string {
  if (p.input === 0 && p.output === 0) return '免费'
  return `¥${p.input}/¥${p.output} per M`
}

export function formatContextWindow(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(n % 1000000 === 0 ? 0 : 1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}K`
  return String(n)
}

export function calculateCost(
  inputTokens: number,
  outputTokens: number,
  inputPrice: number,
  outputPrice: number
): number {
  return (inputTokens / 1_000_000) * inputPrice + (outputTokens / 1_000_000) * outputPrice
}

export async function getModelPricing(modelKey: string): Promise<ModelPricingInfo | null> {
  const cached = pricingCache.get(modelKey)
  if (cached && cached.expiresAt > Date.now()) return cached.value
  const inflight = pricingInflight.get(modelKey)
  if (inflight) return (await inflight).value

  const request = loadModelPricing(modelKey)
  pricingInflight.set(modelKey, request)
  try {
    const result = await request
    const pricing = result.value
    if (result.databaseAvailable || pricing) {
      pricingCache.set(modelKey, {
        value: pricing,
        expiresAt: Date.now() + PRICING_CACHE_TTL_MS,
      })
      while (pricingCache.size > 500) {
        const oldestKey = pricingCache.keys().next().value
        if (!oldestKey) break
        pricingCache.delete(oldestKey)
      }
    }
    return pricing
  } finally {
    if (pricingInflight.get(modelKey) === request) pricingInflight.delete(modelKey)
  }
}

async function loadModelPricing(modelKey: string): Promise<PricingLookupResult> {
  let databaseAvailable = true
  try {
    const { db } = await import('@/lib/db')
    const record = await db.modelPricing.findUnique({ where: { modelKey } })
    if (record?.enabled) {
      return { value: {
        input: record.inputPrice,
        output: record.outputPrice,
        currency: record.currency || 'CNY',
        source: 'db',
      }, databaseAvailable }
    }
  } catch {
    databaseAvailable = false
  }

  try {
    const { db } = await import('@/lib/db')
    const { parseCustomModel } = await import('@/lib/llm')
    const parsed = parseCustomModel(modelKey)
    if (parsed) {
      const cp = await db.customProvider.findUnique({ where: { id: parsed.providerId } })
      const models = JSON.parse(cp?.models || '[]') as Array<{
        id: string; inputPrice?: number; outputPrice?: number
      }>
      const model = models.find((item) => item.id === parsed.modelId)
      if (model && (model.inputPrice !== undefined || model.outputPrice !== undefined)) {
        return { value: {
          input: model.inputPrice ?? 0,
          output: model.outputPrice ?? 0,
          currency: 'CNY',
          source: 'db',
        }, databaseAvailable }
      }
    }
  } catch {
    databaseAvailable = false
  }
  return { value: null, databaseAvailable }
}

export async function getAllModelPricings(): Promise<Map<string, { input: number; output: number }>> {
  const result = new Map<string, { input: number; output: number }>()

  try {
    const { db } = await import('@/lib/db')
    const records = await db.modelPricing.findMany({ where: { enabled: true } })
    for (const r of records) {
      result.set(r.modelKey, { input: r.inputPrice, output: r.outputPrice })
    }

    const providers = await db.customProvider.findMany({ where: { enabled: true } })
    for (const cp of providers) {
      const models = JSON.parse(cp.models || '[]') as Array<{
        id: string; name: string; inputPrice?: number; outputPrice?: number
      }>
      for (const m of models) {
        if (m.inputPrice !== undefined || m.outputPrice !== undefined) {
          const modelKey = `custom:${cp.id}:${m.id}`
          result.set(modelKey, {
            input: m.inputPrice ?? 0,
            output: m.outputPrice ?? 0,
          })
        }
      }
    }
  } catch {
    // DB 查询失败，返回空 Map
  }

  return result
}
