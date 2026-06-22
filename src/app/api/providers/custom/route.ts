import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { invalidateProviderConfigCache } from '@/lib/llm'
import { isSSRFSafe, encryptApiKey } from '@/lib/security'

export const dynamic = 'force-dynamic'

// GET /api/providers/custom — 列出所有自定义服务商（apiKey 脱敏）
export async function GET() {
  const providers = await db.customProvider.findMany({
    orderBy: { createdAt: 'desc' },
  })
  const result = providers.map((p) => ({
    id: p.id,
    name: p.name,
    baseUrl: p.baseUrl,
    apiKeyMasked: p.apiKey ? maskKey(p.apiKey) : '',
    apiKeyConfigured: !!p.apiKey,
    models: JSON.parse(p.models || '[]') as Array<{ id: string; name: string }>,
    enabled: p.enabled,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  }))
  return NextResponse.json({ providers: result })
}

// POST /api/providers/custom — 新建自定义服务商
export async function POST(req: NextRequest) {
  try {
    const body = await req.json()
    const { name, baseUrl, apiKey, models } = body
    if (!name || !baseUrl) {
      return NextResponse.json({ error: 'name 和 baseUrl 必填' }, { status: 400 })
    }
    // SSRF 防护：验证 baseUrl 不指向内网
    if (!isSSRFSafe(String(baseUrl))) {
      return NextResponse.json({ error: 'baseUrl 不安全：不允许指向内网或元数据服务' }, { status: 400 })
    }
    const provider = await db.customProvider.create({
      data: {
        name: String(name),
        baseUrl: String(baseUrl),
        apiKey: apiKey ? encryptApiKey(String(apiKey)) : '',
        models: JSON.stringify(Array.isArray(models) ? models : []),
        enabled: true,
      },
    })
    invalidateProviderConfigCache()
    return NextResponse.json({
      provider: {
        id: provider.id,
        name: provider.name,
        baseUrl: provider.baseUrl,
        apiKeyMasked: provider.apiKey ? maskKey(provider.apiKey) : '',
        apiKeyConfigured: !!provider.apiKey,
        models: JSON.parse(provider.models || '[]'),
        enabled: provider.enabled,
      },
    }, { status: 201 })
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 })
  }
}

function maskKey(key: string): string {
  if (key.length <= 8) return '••••'
  return key.slice(0, 4) + '••••' + key.slice(-4)
}
