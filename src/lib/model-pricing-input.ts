// ====================================================
// 模型定价输入校验（计费核心数据）
//
// 消费方：POST /api/settings/model-pricing、PATCH /api/settings/model-pricing/[id]
// 目标：拒绝 NaN / Infinity / 负数 / 非法币种 / 未知字段，
//       避免将非法价格静默写成 0 导致计费失真。
// ====================================================

const MAX_MODEL_KEY_LENGTH = 200
const MAX_DISPLAY_NAME_LENGTH = 200
const MAX_PRICE = 100_000_000
const CURRENCY_PATTERN = /^[A-Z]{3}$/

export interface ModelPricingInput {
  modelKey?: string
  displayName?: string
  inputPrice?: number
  outputPrice?: number
  currency?: string
  enabled?: boolean
}

export type PricingValidationResult = { ok: true; value: ModelPricingInput } | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function checkPrice(value: unknown, field: string): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > MAX_PRICE) {
    return { ok: false, error: `${field} 必须是 0 到 ${MAX_PRICE} 之间的数字` }
  }
  return { ok: true, value }
}

export function validateModelPricingInput(
  input: unknown,
  options: { partial?: boolean } = {},
): PricingValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const partial = options.partial === true
  const allowed = new Set(['modelKey', 'displayName', 'inputPrice', 'outputPrice', 'currency', 'enabled'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }

  const value: ModelPricingInput = {}
  if (input.modelKey !== undefined || !partial) {
    if (typeof input.modelKey !== 'string' || !input.modelKey.trim() ||
        input.modelKey.length > MAX_MODEL_KEY_LENGTH) {
      return { ok: false, error: 'modelKey 必填且不超过 200 字符' }
    }
    value.modelKey = input.modelKey.trim()
  }
  if (input.displayName !== undefined) {
    if (typeof input.displayName !== 'string' || input.displayName.length > MAX_DISPLAY_NAME_LENGTH) {
      return { ok: false, error: 'displayName 过长' }
    }
    value.displayName = input.displayName
  }
  if (input.inputPrice !== undefined || !partial) {
    const checked = checkPrice(input.inputPrice, 'inputPrice')
    if (!checked.ok) return checked
    value.inputPrice = checked.value
  }
  if (input.outputPrice !== undefined || !partial) {
    const checked = checkPrice(input.outputPrice, 'outputPrice')
    if (!checked.ok) return checked
    value.outputPrice = checked.value
  }
  if (input.currency !== undefined) {
    if (typeof input.currency !== 'string' || !CURRENCY_PATTERN.test(input.currency)) {
      return { ok: false, error: 'currency 必须是三位大写币种代码' }
    }
    value.currency = input.currency
  } else if (!partial) {
    value.currency = 'CNY'
  }
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') return { ok: false, error: 'enabled 必须是布尔值' }
    value.enabled = input.enabled
  } else if (!partial) {
    value.enabled = true
  }
  return { ok: true, value }
}
