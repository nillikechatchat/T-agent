import { db } from '@/lib/db'
import type { ModelProviderData, ModelInfo, ProviderType } from '@/lib/protocol-stack/types'
import { decryptApiKey, encryptApiKey, isModelProviderUrlSafe } from '@/lib/crypto'

export async function addProvider(data: ModelProviderData) {
  if (data.baseUrl && !isModelProviderUrlSafe(data.baseUrl)) {
    throw new Error('服务商 baseUrl 不安全：仅支持 HTTP(S) 且禁止云元数据地址')
  }
  return db.modelProvider.create({
    data: {
      name: data.name,
      type: data.type,
      baseUrl: data.baseUrl,
      apiKeyEnc: data.apiKey ? encryptApiKey(data.apiKey) : '',
      models: JSON.stringify(data.models),
    },
  })
}

export async function updateProvider(id: string, data: Partial<ModelProviderData>) {
  if (data.baseUrl !== undefined && data.baseUrl && !isModelProviderUrlSafe(data.baseUrl)) {
    throw new Error('服务商 baseUrl 不安全：仅支持 HTTP(S) 且禁止云元数据地址')
  }
  return db.modelProvider.update({
    where: { id },
    data: {
      ...(data.name !== undefined && { name: data.name }),
      ...(data.type !== undefined && { type: data.type }),
      ...(data.baseUrl !== undefined && { baseUrl: data.baseUrl }),
      ...(data.apiKey !== undefined && {
        apiKeyEnc: data.apiKey ? encryptApiKey(data.apiKey) : '',
      }),
      ...(data.models !== undefined && { models: JSON.stringify(data.models) }),
    },
  })
}

export async function deleteProvider(id: string) {
  return db.modelProvider.delete({ where: { id } })
}

export async function listProviders(type?: ProviderType) {
  return db.modelProvider.findMany({
    where: { status: 'active', ...(type ? { type } : {}) },
    orderBy: { name: 'asc' },
  })
}

export async function getProvider(id: string) {
  return db.modelProvider.findFirst({ where: { id, status: 'active' } })
}

export async function getProviderModels(providerId: string): Promise<ModelInfo[]> {
  const provider = await getProvider(providerId)
  if (!provider) return []
  try {
    return JSON.parse(provider.models) as ModelInfo[]
  } catch {
    return []
  }
}

export async function checkProviderHealth(providerId: string): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
  const provider = await getProvider(providerId)
  if (!provider) return { ok: false, latencyMs: 0, error: 'Provider not found' }
  const start = Date.now()
  try {
    if (!isModelProviderUrlSafe(provider.baseUrl)) {
      const latencyMs = Date.now() - start
      const error = '服务商 baseUrl 不安全'
      await db.modelProvider.update({
        where: { id: providerId },
        data: { healthCheck: JSON.stringify({ ok: false, latencyMs, error, checkedAt: new Date().toISOString() }) },
      }).catch(() => {})
      return { ok: false, latencyMs, error }
    }
    // Simple health check: try to fetch models list
    const response = await fetch(`${provider.baseUrl}/models`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${decryptApiKey(provider.apiKeyEnc)}` },
      signal: AbortSignal.timeout(10000),
    })
    const latencyMs = Date.now() - start
    if (!response.ok) {
      const error = `HTTP ${response.status}`
      await db.modelProvider.update({ where: { id: providerId }, data: { healthCheck: JSON.stringify({ ok: false, latencyMs, error, checkedAt: new Date().toISOString() }) } })
      return { ok: false, latencyMs, error }
    }
    await db.modelProvider.update({ where: { id: providerId }, data: { healthCheck: JSON.stringify({ ok: true, latencyMs, checkedAt: new Date().toISOString() }) } })
    return { ok: true, latencyMs }
  } catch {
    const latencyMs = Date.now() - start
    const error = '服务商健康检查失败'
    await db.modelProvider.update({ where: { id: providerId }, data: { healthCheck: JSON.stringify({ ok: false, latencyMs, error, checkedAt: new Date().toISOString() }) } })
    return { ok: false, latencyMs, error }
  }
}
