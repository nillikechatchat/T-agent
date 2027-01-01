// ====================================================
// MCP 服务器配置输入校验与连接前安全检查
//
// 消费方：POST/PATCH /api/mcp/servers、POST /api/mcp/connect
// 目标：阻止任意命令执行与 SSRF（连接内网服务 / 云元数据），
//       并在写入前统一约束字段类型与体积，避免脏数据进入数据库。
// ====================================================

import { isSSRFSafe } from '@/lib/crypto'
import { checkCommandSafety } from '@/lib/security'

export const MCP_TRANSPORTS = ['stdio', 'http', 'sse', 'streamable-http'] as const
export type McpTransport = (typeof MCP_TRANSPORTS)[number]

const MAX_NAME_LENGTH = 120
const MAX_DESCRIPTION_LENGTH = 2000
const MAX_COMMAND_LENGTH = 500
const MAX_URL_LENGTH = 2000
const MAX_ARGS = 50
const MAX_ARGS_TOTAL_LENGTH = 8000
const MAX_ENV_KEYS = 30
const MAX_ENV_TOTAL_LENGTH = 8000
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/
const FORBIDDEN_ENV_KEYS = new Set([
  'PATH', 'HOME', 'SHELL', 'NODE_OPTIONS', 'LD_PRELOAD', 'LD_LIBRARY_PATH',
  'DYLD_INSERT_LIBRARIES', 'COMSPEC', 'SYSTEMROOT', 'DATABASE_URL',
])
const SHELL_METACHARACTERS = /[|&;<>`$()\r\n]/

export interface McpServerFields {
  name?: string
  description?: string
  transport?: string
  command?: string
  args?: string
  url?: string
  env?: string
  enabled?: boolean
  autoConnect?: boolean
}

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function parseStringifiedArray(value: unknown, label: string): ValidationResult<string[]> {
  if (value === undefined || value === null || value === '') return { ok: true, value: [] }
  let parsed: unknown = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      return { ok: false, error: `${label} 格式错误` }
    }
  }
  if (!Array.isArray(parsed)) return { ok: false, error: `${label} 必须是数组` }
  if (parsed.length > MAX_ARGS) return { ok: false, error: `${label} 数量过多` }
  const strings: string[] = []
  let total = 0
  for (const item of parsed) {
    if (typeof item !== 'string') return { ok: false, error: `${label} 项必须是字符串` }
    total += item.length
    if (total > MAX_ARGS_TOTAL_LENGTH) return { ok: false, error: `${label} 过长` }
    strings.push(item)
  }
  return { ok: true, value: strings }
}

function parseStringifiedEnv(value: unknown): ValidationResult<string> {
  if (value === undefined || value === null || value === '') return { ok: true, value: '{}' }
  let parsed: unknown = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      return { ok: false, error: 'env 格式错误' }
    }
  }
  if (!isPlainObject(parsed)) return { ok: false, error: 'env 必须是对象' }
  const keys = Object.keys(parsed)
  if (keys.length > MAX_ENV_KEYS) return { ok: false, error: 'env 项过多' }
  let total = 0
  for (const key of keys) {
    const val = parsed[key]
    if (!ENV_KEY_PATTERN.test(key) || FORBIDDEN_ENV_KEYS.has(key)) {
      return { ok: false, error: `env 键名不合规: ${key}` }
    }
    if (typeof val !== 'string') return { ok: false, error: 'env 值必须是字符串' }
    total += key.length + val.length
    if (total > MAX_ENV_TOTAL_LENGTH) return { ok: false, error: 'env 过长' }
  }
  return { ok: true, value: JSON.stringify(parsed) }
}

function validateCommand(command: unknown): ValidationResult<string> {
  if (typeof command !== 'string') return { ok: false, error: 'command 必须是字符串' }
  const trimmed = command.trim()
  if (!trimmed || trimmed.length > MAX_COMMAND_LENGTH) {
    return { ok: false, error: 'command 为空或过长' }
  }
  if (SHELL_METACHARACTERS.test(trimmed)) {
    return { ok: false, error: 'command 不允许包含 shell 元字符' }
  }
  const safety = checkCommandSafety(trimmed)
  if (!safety.safe) return { ok: false, error: safety.reason || 'command 不安全' }
  return { ok: true, value: command }
}

function validateUrl(url: unknown): ValidationResult<string> {
  if (typeof url !== 'string') return { ok: false, error: 'url 必须是字符串' }
  if (!url) return { ok: false, error: 'url 必填' }
  if (url.length > MAX_URL_LENGTH || !isSSRFSafe(url)) {
    return { ok: false, error: 'url 不合法或指向受限地址' }
  }
  return { ok: true, value: url }
}

/** 校验要写入数据库的 MCP 服务器字段；partial=true 时用于 PATCH 增量校验 */
export function validateMcpServerInput(
  input: unknown,
  options: { partial?: boolean } = {},
): ValidationResult<McpServerFields> {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const partial = options.partial === true
  const result: McpServerFields = {}
  const allowed = new Set([
    'name', 'description', 'transport', 'command', 'args', 'url', 'env', 'enabled', 'autoConnect',
  ])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }

  if (input.name !== undefined || !partial) {
    if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > MAX_NAME_LENGTH) {
      return { ok: false, error: 'name 必填且不超过 120 字符' }
    }
    result.name = input.name.trim()
  }
  if (input.description !== undefined) {
    if (typeof input.description !== 'string' || input.description.length > MAX_DESCRIPTION_LENGTH) {
      return { ok: false, error: 'description 过长' }
    }
    result.description = input.description
  }
  if (input.transport !== undefined || !partial) {
    if (typeof input.transport !== 'string' ||
        !(MCP_TRANSPORTS as readonly string[]).includes(input.transport)) {
      return { ok: false, error: 'transport 不支持' }
    }
    result.transport = input.transport
  }
  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') return { ok: false, error: 'enabled 必须是布尔值' }
    result.enabled = input.enabled
  } else if (!partial) {
    result.enabled = true
  }
  if (input.autoConnect !== undefined) {
    if (typeof input.autoConnect !== 'boolean') return { ok: false, error: 'autoConnect 必须是布尔值' }
    result.autoConnect = input.autoConnect
  } else if (!partial) {
    result.autoConnect = false
  }

  // 模式字段一致性：HTTP 类要求安全 URL 且不保留命令；stdio 要求安全 command 且不保留 url。
  // partial 模式下 transport 可能未知，此时先按提供的字段收集，由调用方合并后再次完整校验。
  const effectiveTransport = result.transport
  if (effectiveTransport === 'stdio') {
    if (input.command !== undefined) {
      const checked = validateCommand(input.command)
      if (!checked.ok) return checked
      result.command = checked.value
    } else if (partial) {
      // 增量更新未提供 command，保持原值由调用方合并
      result.command = undefined
    } else {
      return { ok: false, error: 'stdio 模式缺少 command' }
    }
    const args = input.args !== undefined || !partial
      ? parseStringifiedArray(input.args, 'args')
      : { ok: true as const, value: [] }
    if (!args.ok) return args
    result.args = JSON.stringify(args.value)
    const env = input.env !== undefined || !partial
      ? parseStringifiedEnv(input.env)
      : { ok: true as const, value: '{}' }
    if (!env.ok) return env
    result.env = env.value
    result.url = ''
  } else if (effectiveTransport && effectiveTransport !== 'stdio') {
    if (input.url !== undefined) {
      const checked = validateUrl(input.url)
      if (!checked.ok) return checked
      result.url = checked.value
    } else if (partial) {
      result.url = undefined
    } else {
      return { ok: false, error: `${effectiveTransport} 模式缺少 url` }
    }
    result.command = ''
    result.args = '[]'
    result.env = '{}'
  } else {
    // transport 未知（partial 增量）：仍要校验并保留各字段，供合并后复验
    if (input.command !== undefined) {
      const checked = validateCommand(input.command)
      if (!checked.ok) return checked
      result.command = checked.value
    }
    if (input.args !== undefined) {
      const checked = parseStringifiedArray(input.args, 'args')
      if (!checked.ok) return checked
      result.args = JSON.stringify(checked.value)
    }
    if (input.env !== undefined) {
      const checked = parseStringifiedEnv(input.env)
      if (!checked.ok) return checked
      result.env = checked.value
    }
    if (input.url !== undefined) {
      const checked = validateUrl(input.url)
      if (!checked.ok) return checked
      result.url = checked.value
    }
  }

  return { ok: true, value: result }
}

/** 连接前复验数据库中已有的服务器配置，阻止旧数据/异常数据触发 SSRF 或任意命令 */
export function validateMcpServerForConnection(server: {
  transport: string
  command?: string | null
  args?: string | null
  url?: string | null
  env?: string | null
}): ValidationResult<{ args: string[]; env?: Record<string, string>; url?: string }> {
  if (!(MCP_TRANSPORTS as readonly string[]).includes(server.transport)) {
    return { ok: false, error: `不支持的传输方式: ${server.transport}` }
  }
  if (server.transport === 'stdio') {
    const command = validateCommand(server.command)
    if (!command.ok) return command
    const args = parseStringifiedArray(server.args, 'args')
    if (!args.ok) return args
    const env = parseStringifiedEnv(server.env)
    if (!env.ok) return env
    return { ok: true, value: { args: args.value, env: JSON.parse(env.value) as Record<string, string> } }
  }
  const url = validateUrl(server.url)
  if (!url.ok) return url
  return { ok: true, value: { url: url.value, args: [] } }
}
