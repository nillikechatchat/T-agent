// ====================================================
// Matrix Bridge 登录 / 注册输入校验
//
// 消费方：POST /api/matrix/login、POST /api/matrix/register
// 目标：校验字段类型与体积，homeserver 仅允许 HTTP(S) 并阻断云元数据地址，
//       避免把畸形/危险地址透传给 bridge 发起对外请求。
// ====================================================

import { isModelProviderUrlSafe } from '@/lib/crypto'

const MAX_URL_LENGTH = 1000
const MAX_USERNAME_LENGTH = 255
const MAX_PASSWORD_LENGTH = 512
const MAX_TOKEN_LENGTH = 4096
const MAX_DISPLAY_NAME_LENGTH = 200

export type MatrixValidationResult = { ok: true; value: Record<string, unknown> } | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function checkString(
  value: unknown,
  field: string,
  max: number,
  options: { allowEmpty?: boolean } = {},
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: `${field} 必须是字符串` }
  if (!options.allowEmpty && !value.trim()) return { ok: false, error: `${field} 不能为空` }
  if (value.length > max) return { ok: false, error: `${field} 过长` }
  return { ok: true, value }
}

function checkHomeserver(value: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const checked = checkString(value, 'homeserver', MAX_URL_LENGTH)
  if (!checked.ok) return checked
  if (!isModelProviderUrlSafe(checked.value)) {
    return { ok: false, error: 'homeserver 必须是合法的 HTTP(S) 地址' }
  }
  return checked
}

export function validateMatrixLoginInput(input: unknown): MatrixValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const allowed = new Set(['homeserver', 'username', 'password', 'accessToken', 'deviceId'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }
  const homeserver = checkHomeserver(input.homeserver)
  if (!homeserver.ok) return homeserver
  if (input.accessToken === undefined && !(input.username && input.password)) {
    return { ok: false, error: '需要提供 accessToken 或 username+password' }
  }
  const value: Record<string, unknown> = { homeserver: homeserver.value }
  if (input.username !== undefined) {
    const checked = checkString(input.username, 'username', MAX_USERNAME_LENGTH)
    if (!checked.ok) return checked
    value.username = checked.value
  }
  if (input.password !== undefined) {
    const checked = checkString(input.password, 'password', MAX_PASSWORD_LENGTH)
    if (!checked.ok) return checked
    value.password = checked.value
  }
  if (input.accessToken !== undefined) {
    const checked = checkString(input.accessToken, 'accessToken', MAX_TOKEN_LENGTH)
    if (!checked.ok) return checked
    value.accessToken = checked.value
  }
  if (input.deviceId !== undefined) {
    const checked = checkString(input.deviceId, 'deviceId', MAX_USERNAME_LENGTH)
    if (!checked.ok) return checked
    value.deviceId = checked.value
  }
  return { ok: true, value }
}

export function validateMatrixRegisterInput(input: unknown): MatrixValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const allowed = new Set(['username', 'password', 'homeserver', 'displayName'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }
  const username = checkString(input.username, 'username', MAX_USERNAME_LENGTH)
  if (!username.ok) return username
  const password = checkString(input.password, 'password', MAX_PASSWORD_LENGTH)
  if (!password.ok) return password
  const value: Record<string, unknown> = { username: username.value, password: password.value }
  if (input.homeserver !== undefined) {
    const checked = checkHomeserver(input.homeserver)
    if (!checked.ok) return checked
    value.homeserver = checked.value
  }
  if (input.displayName !== undefined) {
    const checked = checkString(input.displayName, 'displayName', MAX_DISPLAY_NAME_LENGTH, { allowEmpty: true })
    if (!checked.ok) return checked
    value.displayName = checked.value
  }
  return { ok: true, value }
}
