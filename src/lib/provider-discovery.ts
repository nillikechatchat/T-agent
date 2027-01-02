// ====================================================
// 模型服务商远程模型拉取与预设目录（Provider Model Discovery）
// 支持：
// 1. OpenAI 兼容 /models 接口自动拉取与规范化解析
// 2. OpenRouter / OneAPI / SiliconFlow / DeepSeek / 智谱 / DashScope 等预设模板
// 3. 远程模型列表与本地已配置价格的无损合并
// ====================================================

export interface CustomProviderModelItem {
  id: string
  name: string
  inputPrice?: number
  outputPrice?: number
  ownedBy?: string
  contextWindow?: number
}

export interface ProviderPreset {
  key: string
  name: string
  baseUrl: string
  description: string
  defaultModels: CustomProviderModelItem[]
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    key: 'deepseek',
    name: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com/v1',
    description: 'DeepSeek-V3 / R1 官方 OpenAI 兼容端点',
    defaultModels: [
      { id: 'deepseek-chat', name: 'DeepSeek V3', inputPrice: 2, outputPrice: 8 },
      { id: 'deepseek-reasoner', name: 'DeepSeek R1', inputPrice: 4, outputPrice: 16 },
    ],
  },
  {
    key: 'siliconflow',
    name: 'SiliconFlow 硅基流动',
    baseUrl: 'https://api.siliconflow.cn/v1',
    description: '支持 Qwen / DeepSeek / GLM 等开源与商业模型高速推理',
    defaultModels: [
      { id: 'deepseek-ai/DeepSeek-V3', name: 'DeepSeek V3 (SF)', inputPrice: 2, outputPrice: 8 },
      { id: 'deepseek-ai/DeepSeek-R1', name: 'DeepSeek R1 (SF)', inputPrice: 4, outputPrice: 16 },
      { id: 'Qwen/Qwen2.5-72B-Instruct', name: 'Qwen 2.5 72B', inputPrice: 4.13, outputPrice: 4.13 },
    ],
  },
  {
    key: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    description: '全球主流大模型聚合路由网关',
    defaultModels: [
      { id: 'openai/gpt-4o', name: 'GPT-4o', inputPrice: 18, outputPrice: 72 },
      { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', inputPrice: 21.6, outputPrice: 108 },
      { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro', inputPrice: 9, outputPrice: 36 },
    ],
  },
  {
    key: 'dashscope',
    name: '阿里云百炼 (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    description: '通义千问 Qwen-Max / Plus / Coder 官方兼容接口',
    defaultModels: [
      { id: 'qwen-max', name: 'Qwen Max', inputPrice: 2.4, outputPrice: 9.6 },
      { id: 'qwen-plus', name: 'Qwen Plus', inputPrice: 0.8, outputPrice: 2.0 },
      { id: 'qwen-coder-plus', name: 'Qwen Coder Plus', inputPrice: 3.5, outputPrice: 7.0 },
    ],
  },
  {
    key: 'zhipu',
    name: '智谱清言 (BigModel)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    description: 'GLM-4.5 / GLM-4-Plus / GLM-4-Flash 官方端点',
    defaultModels: [
      { id: 'glm-4-plus', name: 'GLM-4 Plus', inputPrice: 5, outputPrice: 5 },
      { id: 'glm-4-air', name: 'GLM-4 Air', inputPrice: 0.5, outputPrice: 0.5 },
      { id: 'glm-4-flash', name: 'GLM-4 Flash', inputPrice: 0, outputPrice: 0 },
    ],
  },
  {
    key: 'openai',
    name: 'OpenAI 官方',
    baseUrl: 'https://api.openai.com/v1',
    description: 'OpenAI 官方 API',
    defaultModels: [
      { id: 'gpt-4o', name: 'GPT-4o', inputPrice: 18, outputPrice: 72 },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', inputPrice: 1.08, outputPrice: 4.32 },
      { id: 'o3-mini', name: 'o3-mini', inputPrice: 7.9, outputPrice: 31.6 },
    ],
  },
]

export function formatModelDisplayName(modelId: string, rawName?: string): string {
  if (rawName && rawName.trim() && rawName.trim() !== modelId) {
    return rawName.trim()
  }
  const shortId = modelId.includes('/') ? modelId.split('/').pop()! : modelId
  return shortId
}

function parsePricePerMillion(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    // 若单价极小（如 OpenRouter 按 per-token 0.0000025 计价），自动换算为每百万 token
    return value > 0 && value < 0.001
      ? Math.round(value * 1_000_000 * 1000) / 1000
      : Math.round(value * 1000) / 1000
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number.parseFloat(value.trim())
    if (Number.isFinite(parsed) && parsed >= 0) {
      return parsed > 0 && parsed < 0.001
        ? Math.round(parsed * 1_000_000 * 1000) / 1000
        : Math.round(parsed * 1000) / 1000
    }
  }
  return undefined
}

export function parseRemoteModelsPayload(payload: unknown): CustomProviderModelItem[] {
  if (!payload || typeof payload !== 'object') return []
  const obj = payload as Record<string, unknown>
  const rawList: unknown[] = Array.isArray(payload)
    ? payload
    : Array.isArray(obj.data)
      ? obj.data
      : Array.isArray(obj.models)
        ? obj.models
        : []

  const seen = new Set<string>()
  const result: CustomProviderModelItem[] = []
  const MAX_REMOTE_MODELS = 1000

  for (const item of rawList) {
    if (result.length >= MAX_REMOTE_MODELS) break
    if (typeof item === 'string') {
      const id = item.trim()
      if (!id || seen.has(id)) continue
      seen.add(id)
      result.push({ id, name: formatModelDisplayName(id) })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    const id = String(record.id ?? record.model ?? record.name ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)

    const displayName = formatModelDisplayName(
      id,
      typeof record.name === 'string' ? record.name : undefined
    )
    const pricing =
      record.pricing && typeof record.pricing === 'object'
        ? (record.pricing as Record<string, unknown>)
        : undefined
    const inputPrice =
      parsePricePerMillion(record.inputPrice) ??
      parsePricePerMillion(pricing?.prompt) ??
      parsePricePerMillion(pricing?.input)
    const outputPrice =
      parsePricePerMillion(record.outputPrice) ??
      parsePricePerMillion(pricing?.completion) ??
      parsePricePerMillion(pricing?.output)

    const modelItem: CustomProviderModelItem = { id, name: displayName }
    if (inputPrice !== undefined) modelItem.inputPrice = inputPrice
    if (outputPrice !== undefined) modelItem.outputPrice = outputPrice
    if (typeof record.owned_by === 'string' && record.owned_by) {
      modelItem.ownedBy = record.owned_by
    }
    const ctxLen = Number(record.context_length ?? record.contextWindow ?? 0)
    if (Number.isFinite(ctxLen) && ctxLen > 0) {
      modelItem.contextWindow = ctxLen
    }
    result.push(modelItem)
  }

  return result
}

export function mergeDiscoveredModels(
  existing: CustomProviderModelItem[],
  discovered: CustomProviderModelItem[],
  selectedIds?: string[]
): {
  merged: CustomProviderModelItem[]
  addedCount: number
  updatedCount: number
} {
  const existingMap = new Map(existing.map((m) => [m.id, m]))
  const filterSet =
    selectedIds && selectedIds.length > 0 ? new Set(selectedIds) : null
  const candidates = filterSet
    ? discovered.filter((m) => filterSet.has(m.id))
    : discovered

  const merged = [...existing]
  let addedCount = 0
  let updatedCount = 0

  for (const remote of candidates) {
    const current = existingMap.get(remote.id)
    if (!current) {
      const entry: CustomProviderModelItem = {
        id: remote.id,
        name: remote.name || remote.id,
        ...(remote.inputPrice !== undefined && { inputPrice: remote.inputPrice }),
        ...(remote.outputPrice !== undefined && { outputPrice: remote.outputPrice }),
      }
      merged.push(entry)
      existingMap.set(remote.id, entry)
      addedCount++
    } else {
      let changed = false
      if (current.inputPrice === undefined && remote.inputPrice !== undefined) {
        current.inputPrice = remote.inputPrice
        changed = true
      }
      if (current.outputPrice === undefined && remote.outputPrice !== undefined) {
        current.outputPrice = remote.outputPrice
        changed = true
      }
      if (changed) updatedCount++
    }
  }

  return { merged, addedCount, updatedCount }
}

export async function discoverRemoteModels(options: {
  baseUrl: string
  apiKey?: string
  timeoutMs?: number
}): Promise<{
  ok: boolean
  latencyMs: number
  models: CustomProviderModelItem[]
  endpoint: string
  error?: string
}> {
  const trimmedBase = options.baseUrl.trim().replace(/\/+$/, '')
  const endpoint = `${trimmedBase}/models`
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }
  if (options.apiKey && options.apiKey.trim()) {
    headers.Authorization = `Bearer ${options.apiKey.trim()}`
  }

  const start = Date.now()
  try {
    const response = await fetch(endpoint, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(options.timeoutMs ?? 12000),
    })
    const latencyMs = Date.now() - start
    if (!response.ok) {
      // 上游错误体不可信：只取前 200 字符用于排障，且剥离控制字符，避免把
      // 内部端点详情/超长 HTML 回显到客户端。
      const rawError = await response.text().catch(() => '')
      const errText = rawError
        .slice(0, 200)
        .replace(/[\u0000-\u001f\u007f]+/g, ' ')
        .trim()
      const bodyLength = Number(response.headers.get('content-length') || rawError.length)
      if (Number.isFinite(bodyLength) && bodyLength > 1_000_000) {
        return {
          ok: false,
          latencyMs,
          models: [],
          endpoint,
          error: `远程服务商返回异常响应（HTTP ${response.status}）`,
        }
      }
      return {
        ok: false,
        latencyMs,
        models: [],
        endpoint,
        error: `HTTP ${response.status}${errText ? `: ${errText.slice(0, 160)}` : ''}`,
      }
    }
    const data = await response.json()
    const models = parseRemoteModelsPayload(data)
    return {
      ok: true,
      latencyMs,
      models,
      endpoint,
    }
  } catch (e) {
    const latencyMs = Date.now() - start
    const err = e as Error
    const message =
      err.name === 'TimeoutError' || err.message.includes('timeout')
        ? '请求远程 /models 超时，请检查 Base URL 与网络连通性'
        : err.message || '无法连接远程服务商端点'
    return {
      ok: false,
      latencyMs,
      models: [],
      endpoint,
      error: message,
    }
  }
}
