import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isModelProviderUrlSafe, encryptApiKey, decryptApiKey } from '@/lib/crypto'
import { requireSession } from '@/lib/session-guard'
import { invalidateModelPricingCache } from '@/lib/models'
import { withApiMetrics } from '@/lib/api-response-metrics'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// 自定义服务商模型类型（含可选价格字段）
type CustomModel = { id: string; name: string; inputPrice?: number; outputPrice?: number }

// 规范化 models 数组：确保 id/name 为字符串，价格为数字或 undefined
function normalizeModels(models: unknown): CustomModel[] {
  if (!Array.isArray(models)) return []
  return models
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object')
    .map((m) => {
      const item: CustomModel = {
        id: String(m.id ?? ''),
        name: String(m.name ?? m.id ?? ''),
      }
      if (typeof m.inputPrice === 'number' && !Number.isNaN(m.inputPrice)) {
        item.inputPrice = m.inputPrice
      }
      if (typeof m.outputPrice === 'number' && !Number.isNaN(m.outputPrice)) {
        item.outputPrice = m.outputPrice
      }
      return item
    })
    .filter((m) => m.id)
}

// GET /api/providers/custom — 列出所有自定义服务商（apiKey 脱敏）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return withApiMetrics(req, session.response)

  const providers = await db.customProvider.findMany({
    where: session.role === 'admin'
      ? {}
      : { OR: [{ createdBy: session.userId }, { createdBy: '' }] },
    orderBy: { createdAt: 'desc' },
  })
  const result = providers.map((p) => ({
    id: p.id,
    name: p.name,
    baseUrl: p.baseUrl,
    apiKeyMasked: p.apiKey ? maskKey(decryptApiKey(p.apiKey)) : '',
    apiKeyConfigured: !!p.apiKey,
      createdBy: p.createdBy,
    models: normalizeModels(JSON.parse(p.models || '[]')),
    enabled: p.enabled,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }))
  return withApiMetrics(req, NextResponse.json({ providers: result }))
}

// POST /api/providers/custom — 新建自定义服务商
// models 支持 [{ id, name, inputPrice?, outputPrice? }]，价格为元/百万 token
export async function POST(req: NextRequest) {
  try {
    const session = await requireSession(req)
    if (!session.ok) return withApiMetrics(req, session.response)

    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const body = parsed.body
    const { name, baseUrl, apiKey, models } = body
    if (!name || !baseUrl) {
      return withApiMetrics(req, NextResponse.json({ error: 'name 和 baseUrl 必填' }, { status: 400 }))
    }
    // SSRF 防护：验证 baseUrl 不指向内网
    if (!isModelProviderUrlSafe(String(baseUrl))) {
      return withApiMetrics(req, NextResponse.json({ error: 'baseUrl 不安全：仅支持 HTTP(S)，且禁止云元数据地址' }, { status: 400 }))
    }
    const provider = await db.customProvider.create({
      data: {
        name: String(name),
        baseUrl: String(baseUrl),
        apiKey: apiKey ? encryptApiKey(String(apiKey)) : '',
        models: JSON.stringify(normalizeModels(models)),
        enabled: true,
        createdBy: session.userId,
      },
    })
    invalidateModelPricingCache()
    return withApiMetrics(req, NextResponse.json({
      provider: {
        id: provider.id,
        name: provider.name,
        baseUrl: provider.baseUrl,
        apiKeyMasked: provider.apiKey ? maskKey(decryptApiKey(provider.apiKey)) : '',
        apiKeyConfigured: !!provider.apiKey,
        models: normalizeModels(JSON.parse(provider.models || '[]')),
        enabled: provider.enabled,
      },
    }, { status: 201 }))
  } catch (e) {
    return withApiMetrics(req, NextResponse.json({ error: (e as Error).message }, { status: 500 }))
  }
}

function maskKey(key: string): string {
  if (key.length <= 8) return '••••'
  return key.slice(0, 4) + '••••' + key.slice(-4)
}
