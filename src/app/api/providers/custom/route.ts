import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { isModelProviderUrlSafe, encryptApiKey, decryptApiKey } from '@/lib/crypto'
import { requireSession } from '@/lib/session-guard'
import { invalidateModelPricingCache } from '@/lib/models'
import { withApiMetrics } from '@/lib/api-response-metrics'
import { readJsonBody } from '@/lib/json-body'
import { logger } from '@/lib/logger'
import { normalizeCustomProviderModels, validateCustomProviderInput } from '@/lib/custom-provider-input'

export const dynamic = 'force-dynamic'

const normalizeModels = normalizeCustomProviderModels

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
    if (session.role !== 'admin') {
      return withApiMetrics(req, NextResponse.json({ error: '仅管理员可配置自定义服务商' }, { status: 403 }))
    }

    const parsed = await readJsonBody<any>(req)
    if (!parsed.ok) return parsed.response
    const validated = validateCustomProviderInput(parsed.body)
    if (!validated.ok) {
      return withApiMetrics(req, NextResponse.json({ error: validated.error }, { status: 400 }))
    }
    const { name, baseUrl, apiKey, models } = validated.value
    if (!name || !baseUrl) {
      return withApiMetrics(req, NextResponse.json({ error: 'name 和 baseUrl 必填' }, { status: 400 }))
    }
    // SSRF 防护：验证 baseUrl 不指向内网
    if (!isModelProviderUrlSafe(baseUrl)) {
      return withApiMetrics(req, NextResponse.json({ error: 'baseUrl 不安全：仅支持 HTTP(S)，且禁止云元数据地址' }, { status: 400 }))
    }
    const provider = await db.customProvider.create({
      data: {
        name,
        baseUrl,
        apiKey: apiKey ? encryptApiKey(apiKey) : '',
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
    logger.error('创建自定义服务商失败', { error: e instanceof Error ? e.message : String(e) })
    return withApiMetrics(req, NextResponse.json({ error: '创建自定义服务商失败' }, { status: 500 }))
  }
}

function maskKey(key: string): string {
  if (key.length <= 8) return '••••'
  return key.slice(0, 4) + '••••' + key.slice(-4)
}
