import type { GuardAction } from '@/lib/tool-guard'

export const VALID_GUARD_ACTIONS: GuardAction[] = ['allow', 'deny', 'approve', 'log']
const MAX_NAME = 120
const MAX_SHORT = 200
const MAX_REASON = 1000
const MAX_PATTERN = 1000
const MAX_PRIORITY = 100_000

export type ToolGuardRuleInput = {
  name?: string
  description?: string
  toolName?: string
  pattern?: string
  action?: GuardAction
  reason?: string
  enabled?: boolean
  priority?: number
}

export type ToolGuardRuleValidation = { ok: true; value: ToolGuardRuleInput } | { ok: false; error: string }

export function validateToolGuardRuleInput(
  input: unknown,
  options: { partial?: boolean } = {},
): ToolGuardRuleValidation {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const body = input as Record<string, unknown>
  const allowed = new Set(['name', 'description', 'toolName', 'pattern', 'action', 'reason', 'enabled', 'priority'])
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }
  const partial = options.partial === true
  const value: ToolGuardRuleInput = {}
  for (const field of ['name', 'description', 'toolName', 'pattern', 'reason'] as const) {
    const raw = body[field]
    if (raw === undefined) {
      if (!partial && (field === 'name' || field === 'toolName' || field === 'pattern')) {
        return { ok: false, error: `${field} 必填` }
      }
      continue
    }
    if (typeof raw !== 'string' || !raw.trim()) {
      return { ok: false, error: `${field} 必须是非空字符串` }
    }
    const max = field === 'reason' ? MAX_REASON : field === 'pattern' ? MAX_PATTERN : field === 'name' ? MAX_NAME : MAX_SHORT
    if (raw.length > max) return { ok: false, error: `${field} 不能超过 ${max} 字` }
    value[field] = raw.trim()
  }
  if (body.action !== undefined) {
    if (typeof body.action !== 'string' || !VALID_GUARD_ACTIONS.includes(body.action as GuardAction)) {
      return { ok: false, error: `action 必须是 ${VALID_GUARD_ACTIONS.join('/')} 之一` }
    }
    value.action = body.action as GuardAction
  } else if (!partial) {
    return { ok: false, error: 'action 必填' }
  }
  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return { ok: false, error: 'enabled 必须是布尔值' }
    value.enabled = body.enabled
  }
  if (body.priority !== undefined) {
    if (typeof body.priority !== 'number' || !Number.isInteger(body.priority) || body.priority < 0 || body.priority > MAX_PRIORITY) {
      return { ok: false, error: `priority 必须是 0-${MAX_PRIORITY} 的整数` }
    }
    value.priority = body.priority
  }
  if (value.pattern) {
    try {
      new RegExp(value.pattern)
    } catch {
      return { ok: false, error: 'pattern 不是合法正则表达式' }
    }
  }
  return { ok: true, value }
}
