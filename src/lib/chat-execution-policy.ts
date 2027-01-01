// 聊天请求级执行策略：客户端与服务端共用，保持纯函数且不依赖服务端模块。

export const CHAT_AUTHORIZATION_MODES = [
  'confirm_each',
  'on_exception',
  'post_audit',
  'full_access',
] as const

export type ChatAuthorizationMode = (typeof CHAT_AUTHORIZATION_MODES)[number]

export const CHAT_TOOL_ROUND_MODES = ['auto', 'limited', 'unlimited'] as const

export type ChatToolRoundMode = (typeof CHAT_TOOL_ROUND_MODES)[number]

export const MIN_CHAT_TOOL_ROUNDS = 1
export const MAX_CHAT_TOOL_ROUNDS = 200
export const UNLIMITED_TOOL_ROUNDS = 2_147_483_647

export interface ChatToolRoundSetting {
  mode: ChatToolRoundMode
  maxRounds?: number
}

export interface ChatExecutionPreferences {
  authorization: ChatAuthorizationMode
  toolRounds: ChatToolRoundSetting
}

export interface ChatExecutionPolicy {
  authorization: ChatAuthorizationMode | null
  toolRounds: ChatToolRoundSetting
}

export type ChatExecutionPolicyParseResult =
  | { ok: true; policy: ChatExecutionPolicy }
  | { ok: false; error: string }

export const DEFAULT_CHAT_EXECUTION_PREFERENCES: ChatExecutionPreferences = {
  authorization: 'on_exception',
  toolRounds: { mode: 'auto' },
}

export function isChatAuthorizationMode(value: unknown): value is ChatAuthorizationMode {
  return (
    typeof value === 'string' &&
    (CHAT_AUTHORIZATION_MODES as readonly string[]).includes(value)
  )
}

export function isChatToolRoundMode(value: unknown): value is ChatToolRoundMode {
  return (
    typeof value === 'string' &&
    (CHAT_TOOL_ROUND_MODES as readonly string[]).includes(value)
  )
}

// 更宽松的授权级别需要更高角色：普通用户可使用逐次确认/异常确认/仅审计，
// 全部放权（跳过交互式审批）仅管理员可用。
const AUTHORIZATION_MIN_ROLE: Record<ChatAuthorizationMode, 'viewer' | 'user' | 'admin'> = {
  confirm_each: 'viewer',
  on_exception: 'viewer',
  post_audit: 'user',
  full_access: 'admin',
}

export function isAuthorizationAllowedForRole(
  authorization: ChatAuthorizationMode | null,
  role: string
): boolean {
  if (authorization === null) return true
  if (role === 'admin') return true
  const required = AUTHORIZATION_MIN_ROLE[authorization]
  if (required === 'viewer') return true
  if (required === 'user') return role === 'user' || role === 'viewer'
  return false
}

export function parseChatExecutionPolicy(input: unknown): ChatExecutionPolicyParseResult {
  if (input === undefined || input === null) {
    return {
      ok: true,
      policy: {
        authorization: null,
        toolRounds: { mode: 'auto' },
      },
    }
  }

  if (typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'executionPolicy 必须是对象' }
  }

  const candidate = input as Record<string, unknown>
  let authorization: ChatAuthorizationMode | null = null
  const rawAuthorization = candidate.authorization
  if (
    rawAuthorization !== undefined &&
    rawAuthorization !== null &&
    rawAuthorization !== 'inherit'
  ) {
    if (!isChatAuthorizationMode(rawAuthorization)) {
      return {
        ok: false,
        error: `无效的授权级别，可选值: ${CHAT_AUTHORIZATION_MODES.join(', ')}`,
      }
    }
    authorization = rawAuthorization
  }

  let toolRounds: ChatToolRoundSetting = { mode: 'auto' }
  const rawToolRounds = candidate.toolRounds
  if (rawToolRounds !== undefined && rawToolRounds !== null) {
    if (typeof rawToolRounds !== 'object' || Array.isArray(rawToolRounds)) {
      return { ok: false, error: 'toolRounds 必须是对象' }
    }

    const rounds = rawToolRounds as Record<string, unknown>
    const mode = rounds.mode ?? 'auto'
    if (!isChatToolRoundMode(mode)) {
      return {
        ok: false,
        error: `无效的轮次模式，可选值: ${CHAT_TOOL_ROUND_MODES.join(', ')}`,
      }
    }

    if (mode === 'limited') {
      const maxRounds = rounds.maxRounds
      if (
        typeof maxRounds !== 'number' ||
        !Number.isInteger(maxRounds) ||
        maxRounds < MIN_CHAT_TOOL_ROUNDS ||
        maxRounds > MAX_CHAT_TOOL_ROUNDS
      ) {
        return {
          ok: false,
          error: `指定轮次必须是 ${MIN_CHAT_TOOL_ROUNDS}-${MAX_CHAT_TOOL_ROUNDS} 的整数`,
        }
      }
      toolRounds = { mode, maxRounds }
    } else {
      toolRounds = { mode }
    }
  }

  return {
    ok: true,
    policy: { authorization, toolRounds },
  }
}

export function resolveToolRoundLimit(
  adaptiveDefault: number,
  setting?: ChatToolRoundSetting | null
): number {
  const fallback = Number.isFinite(adaptiveDefault)
    ? Math.max(MIN_CHAT_TOOL_ROUNDS, Math.trunc(adaptiveDefault))
    : MIN_CHAT_TOOL_ROUNDS

  if (!setting || setting.mode === 'auto') return fallback
  if (setting.mode === 'unlimited') return UNLIMITED_TOOL_ROUNDS
  if (setting.mode === 'limited') {
    const requested = setting.maxRounds
    if (typeof requested !== 'number' || !Number.isFinite(requested)) return fallback
    return Math.min(
      MAX_CHAT_TOOL_ROUNDS,
      Math.max(MIN_CHAT_TOOL_ROUNDS, Math.trunc(requested))
    )
  }
  return fallback
}
