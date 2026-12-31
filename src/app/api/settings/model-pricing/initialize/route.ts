import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { invalidateModelPricingCache } from '@/lib/models'
import { withApiMetrics } from '@/lib/api-response-metrics'

export const dynamic = 'force-dynamic'

type ProviderModel = {
  id: string
  name?: string
  inputPrice?: number
  outputPrice?: number
}

function parseModels(raw: string): ProviderModel[] {
  try {
    const parsed: unknown = JSON.parse(raw || '[]')
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
      .map((m) => ({
        id: String(m.id ?? ''),
        name: typeof m.name === 'string' ? m.name : undefined,
        inputPrice: typeof m.inputPrice === 'number' && Number.isFinite(m.inputPrice) ? m.inputPrice : undefined,
        outputPrice: typeof m.outputPrice === 'number' && Number.isFinite(m.outputPrice) ? m.outputPrice : undefined,
      }))
      .filter((m) => m.id)
  } catch {
    return []
  }
}

// POST /api/settings/model-pricing/initialize
// 从「已启用的自定义服务商」中，把带有价格的模型同步进 ModelPricing 表。
//
// 说明：平台不再维护内置厂商模型目录（见 src/lib/models.ts），
// 因此这里没有「内置价格」可写。唯一真实的价格来源是用户自己配置的服务商模型。
// 已存在的记录不会被覆盖，避免冲掉用户手工调整过的价格。
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)
  if (session.role !== 'admin') {
    return withApiMetrics(req, NextResponse.json({ error: '只有管理员可以初始化模型价格' }, { status: 403 }))
  }

  const providers = await db.customProvider.findMany({
    where: { enabled: true },
    orderBy: { createdAt: 'desc' },
  })

  const existingKeys = new Set(
    (await db.modelPricing.findMany({ select: { modelKey: true } })).map((p) => p.modelKey)
  )

  let initialized = 0
  let skipped = 0

  for (const provider of providers) {
    for (const model of parseModels(provider.models)) {
      if (model.inputPrice === undefined && model.outputPrice === undefined) {
        skipped++
        continue
      }
      const modelKey = `custom:${provider.id}:${model.id}`
      if (existingKeys.has(modelKey)) {
        skipped++
        continue
      }
      existingKeys.add(modelKey)
      await db.modelPricing.create({
        data: {
          modelKey,
          displayName: `${provider.name} · ${model.name || model.id}`,
          inputPrice: model.inputPrice ?? 0,
          outputPrice: model.outputPrice ?? 0,
          currency: 'CNY',
          enabled: true,
        },
      })
      initialized++
    }
  }

  invalidateModelPricingCache()
  return withApiMetrics(req, NextResponse.json({ ok: true, initialized, skipped }))
}
