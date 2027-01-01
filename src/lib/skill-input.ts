const ALLOWED_CATEGORIES = new Set(['general', 'coding', 'research', 'creative', 'productivity'])
const MAX_NAME = 120
const MAX_DESCRIPTION = 1000
const MAX_CONTENT = 100_000
const MAX_VERSION = 40
const MAX_LIST_ITEMS = 50
const MAX_ITEM_LENGTH = 100

export interface ValidatedSkillInput {
  name?: string
  description?: string
  content?: string
  tools?: string[]
  tags?: string[]
  category?: 'general' | 'coding' | 'research' | 'creative' | 'productivity'
  enabled?: boolean
  version?: string
}

export type SkillValidationResult = { ok: true; value: ValidatedSkillInput } | { ok: false; error: string }

function validateStringArray(value: unknown, field: string): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value) || value.length > MAX_LIST_ITEMS) {
    return { ok: false, error: `${field} 必须是数组且不超过 ${MAX_LIST_ITEMS} 项` }
  }
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim() || item.length > MAX_ITEM_LENGTH) {
      return { ok: false, error: `${field} 每项必须是非空字符串且不超过 ${MAX_ITEM_LENGTH} 字` }
    }
  }
  return { ok: true, value: value.map((item) => item.trim()) }
}

export function validateSkillInput(input: unknown): SkillValidationResult {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const body = input as Record<string, unknown>
  const allowed = new Set(['name', 'description', 'content', 'tools', 'tags', 'category', 'enabled', 'version'])
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }
  const value: ValidatedSkillInput = {}
  if (body.name !== undefined) {
    if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > MAX_NAME) {
      return { ok: false, error: `name 必填且不超过 ${MAX_NAME} 字` }
    }
    value.name = body.name.trim()
  }
  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > MAX_DESCRIPTION) {
      return { ok: false, error: `description 不超过 ${MAX_DESCRIPTION} 字` }
    }
    value.description = body.description
  }
  if (body.content !== undefined) {
    if (typeof body.content !== 'string' || body.content.length > MAX_CONTENT) {
      return { ok: false, error: `content 不超过 ${MAX_CONTENT} 字` }
    }
    value.content = body.content
  }
  if (body.tools !== undefined) {
    const parsed = validateStringArray(body.tools, 'tools')
    if (!parsed.ok) return parsed
    value.tools = parsed.value
  }
  if (body.tags !== undefined) {
    const parsed = validateStringArray(body.tags, 'tags')
    if (!parsed.ok) return parsed
    value.tags = parsed.value
  }
  if (body.category !== undefined) {
    if (typeof body.category !== 'string' || !ALLOWED_CATEGORIES.has(body.category)) {
      return { ok: false, error: 'category 不合法' }
    }
    value.category = body.category as ValidatedSkillInput['category']
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return { ok: false, error: 'enabled 必须是布尔值' }
    value.enabled = body.enabled
  }
  if (body.version !== undefined) {
    if (typeof body.version !== 'string' || !body.version.trim() || body.version.length > MAX_VERSION) {
      return { ok: false, error: `version 不超过 ${MAX_VERSION} 字` }
    }
    value.version = body.version.trim()
  }
  return { ok: true, value }
}
