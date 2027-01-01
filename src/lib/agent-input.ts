// ====================================================
// 智能体创建 / 更新请求输入校验
//
// 消费方：POST /api/agents、PATCH /api/agents/[id]
// 目标：白名单字段与类型、合法 type/status/runtime、合理的长度与温度边界，
//       防止脏数据进入数据库并避免 500 泄漏内部异常。
// ====================================================

import { AGENT_TYPES } from '@/lib/agents'

const AGENT_TYPE_SET = new Set<string>(AGENT_TYPES.map((item) => item.type))
const AGENT_STATUS_SET = new Set(['active', 'paused'])
const AGENT_RUNTIME_SET = new Set(['built-in', 'mcp', 'external'])

const MAX_NAME_LENGTH = 120
const MAX_DESCRIPTION_LENGTH = 2000
const MAX_SYSTEM_PROMPT_LENGTH = 32_000
const MAX_MODEL_LENGTH = 200
const MAX_CAPABILITIES_LENGTH = 2000
const MAX_TAGS_LENGTH = 1000
const MAX_RUNTIME_CONFIG_LENGTH = 16_000
const MAX_VERSION_NOTE_LENGTH = 500

export const AGENT_WRITABLE_FIELDS = [
  'name', 'description', 'type', 'systemPrompt', 'model', 'temperature',
  'status', 'runtime', 'runtimeConfig', 'capabilities', 'tags', '_versionNote',
] as const

export interface AgentInput {
  name?: string
  description?: string
  type?: string
  systemPrompt?: string
  model?: string
  temperature?: number
  status?: string
  runtime?: string
  runtimeConfig?: string
  capabilities?: string
  tags?: string
  _versionNote?: string
}

export type AgentValidationResult = { ok: true; value: AgentInput } | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function checkString(
  value: unknown,
  field: string,
  max: number,
  options: { allowEmpty?: boolean; trim?: boolean } = {},
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: `${field} 必须是字符串` }
  const result = options.trim ? value.trim() : value
  if (!options.allowEmpty && !result.trim()) return { ok: false, error: `${field} 不能为空` }
  if (result.length > max) return { ok: false, error: `${field} 不能超过 ${max} 字符` }
  return { ok: true, value: result }
}

function checkRuntimeConfig(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  let json: string
  if (typeof value === 'string') {
    json = value
  } else if (isPlainObject(value)) {
    try {
      json = JSON.stringify(value)
    } catch {
      return { ok: false, error: 'runtimeConfig 格式错误' }
    }
  } else {
    return { ok: false, error: 'runtimeConfig 必须是对象或 JSON 字符串' }
  }
  if (json.length > MAX_RUNTIME_CONFIG_LENGTH) return { ok: false, error: 'runtimeConfig 过长' }
  try {
    const parsed = JSON.parse(json) as unknown
    if (!isPlainObject(parsed)) return { ok: false, error: 'runtimeConfig 必须是 JSON 对象' }
  } catch {
    return { ok: false, error: 'runtimeConfig 不是合法 JSON' }
  }
  return { ok: true, value: json }
}

export function validateAgentInput(
  input: unknown,
  options: { partial?: boolean } = {},
): AgentValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const partial = options.partial === true
  const allowed = new Set<string>(AGENT_WRITABLE_FIELDS)
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }

  const value: AgentInput = {}

  if (input.name !== undefined || !partial) {
    const checked = checkString(input.name, 'name', MAX_NAME_LENGTH, { trim: true })
    if (!checked.ok) return checked
    value.name = checked.value
  }
  if (input.description !== undefined) {
    const checked = checkString(input.description, 'description', MAX_DESCRIPTION_LENGTH, { trim: true })
    if (!checked.ok) return checked
    value.description = checked.value
  }
  if (input.type !== undefined || !partial) {
    if (typeof input.type !== 'string' || !AGENT_TYPE_SET.has(input.type)) {
      return { ok: false, error: 'type 不支持' }
    }
    value.type = input.type
  }
  if (input.systemPrompt !== undefined) {
    const checked = checkString(input.systemPrompt, 'systemPrompt', MAX_SYSTEM_PROMPT_LENGTH, { allowEmpty: true })
    if (!checked.ok) return checked
    value.systemPrompt = checked.value
  }
  if (input.model !== undefined) {
    const checked = checkString(input.model, 'model', MAX_MODEL_LENGTH, { trim: true })
    if (!checked.ok) return checked
    value.model = checked.value
  }
  if (input.temperature !== undefined) {
    if (typeof input.temperature !== 'number' || !Number.isFinite(input.temperature) ||
        input.temperature < 0 || input.temperature > 2) {
      return { ok: false, error: 'temperature 必须是 0 到 2 之间的数字' }
    }
    value.temperature = input.temperature
  }
  if (input.status !== undefined) {
    if (typeof input.status !== 'string' || !AGENT_STATUS_SET.has(input.status)) {
      return { ok: false, error: 'status 不支持' }
    }
    value.status = input.status
  }
  if (input.runtime !== undefined) {
    if (typeof input.runtime !== 'string' || !AGENT_RUNTIME_SET.has(input.runtime)) {
      return { ok: false, error: 'runtime 不支持' }
    }
    value.runtime = input.runtime
  }
  if (input.runtimeConfig !== undefined) {
    const checked = checkRuntimeConfig(input.runtimeConfig)
    if (!checked.ok) return checked
    value.runtimeConfig = checked.value
  }
  if (input.capabilities !== undefined) {
    const checked = checkString(input.capabilities, 'capabilities', MAX_CAPABILITIES_LENGTH, { allowEmpty: true })
    if (!checked.ok) return checked
    value.capabilities = checked.value
  }
  if (input.tags !== undefined) {
    const checked = checkString(input.tags, 'tags', MAX_TAGS_LENGTH, { allowEmpty: true })
    if (!checked.ok) return checked
    value.tags = checked.value
  }
  if (input._versionNote !== undefined) {
    const checked = checkString(input._versionNote, '_versionNote', MAX_VERSION_NOTE_LENGTH, { allowEmpty: true })
    if (!checked.ok) return checked
    value._versionNote = checked.value
  }

  return { ok: true, value }
}
