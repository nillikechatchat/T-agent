const MAX_NAME = 120
const MAX_URL = 500
const MAX_API_KEY = 2000
const MAX_MODELS = 200
const MAX_MODEL_ID = 200
const MAX_MODEL_NAME = 200
const MAX_PRICE = 1_000_000

export type CustomProviderModel = { id: string; name: string; inputPrice?: number; outputPrice?: number }

export type CustomProviderValidationResult =
  | { ok: true; value: { name?: string; baseUrl?: string; apiKey?: string; models?: CustomProviderModel[]; enabled?: boolean } }
  | { ok: false; error: string }

function normalizePrice(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_PRICE) return undefined
  return value
}

export function normalizeCustomProviderModels(models: unknown): CustomProviderModel[] {
  if (!Array.isArray(models) || models.length > MAX_MODELS) return []
  return models
    .filter((model): model is Record<string, unknown> => !!model && typeof model === 'object' && !Array.isArray(model))
    .map((model) => ({
      id: typeof model.id === 'string' ? model.id.slice(0, MAX_MODEL_ID) : '',
      name: typeof model.name === 'string'
        ? model.name.slice(0, MAX_MODEL_NAME)
        : typeof model.id === 'string' ? model.id.slice(0, MAX_MODEL_NAME) : '',
      ...(normalizePrice(model.inputPrice) !== undefined ? { inputPrice: normalizePrice(model.inputPrice) } : {}),
      ...(normalizePrice(model.outputPrice) !== undefined ? { outputPrice: normalizePrice(model.outputPrice) } : {}),
    }))
    .filter((model) => !!model.id.trim())
}

export function validateCustomProviderInput(input: unknown): CustomProviderValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const body = input as Record<string, unknown>
  const allowed = new Set(['name', 'baseUrl', 'apiKey', 'models', 'enabled'])
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }
  const value: { name?: string; baseUrl?: string; apiKey?: string; models?: CustomProviderModel[]; enabled?: boolean } = {}
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > MAX_NAME) {
      return { ok: false, error: `name 必填且不超过 ${MAX_NAME} 字` }
    }
    value.name = body.name.trim()
  }
  if (body.baseUrl !== undefined) {
    if (typeof body.baseUrl !== 'string' || !body.baseUrl.trim() || body.baseUrl.length > MAX_URL) {
      return { ok: false, error: `baseUrl 必填且不超过 ${MAX_URL} 字` }
    }
    value.baseUrl = body.baseUrl.trim()
  }
  if (body.apiKey !== undefined) {
    if (typeof body.apiKey !== 'string' || body.apiKey.length > MAX_API_KEY) {
      return { ok: false, error: `apiKey 格式错误且不超过 ${MAX_API_KEY} 字` }
    }
    value.apiKey = body.apiKey
  }
  if (body.models !== undefined) {
    if (!Array.isArray(body.models) || body.models.length > MAX_MODELS) {
      return { ok: false, error: `models 必须是数组且不超过 ${MAX_MODELS} 项` }
    }
    value.models = normalizeCustomProviderModels(body.models)
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return { ok: false, error: 'enabled 必须是布尔值' }
    value.enabled = body.enabled
  }
  return { ok: true, value }
}
