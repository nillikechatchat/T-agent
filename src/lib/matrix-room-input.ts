// ====================================================
// Matrix 房间类接口输入校验
//
// 消费方：/api/matrix/send、invite、join-room、create-room
// 目标：白名单字段 + 严格类型 / 长度 / 数组上限，防止把畸形数据透传给 bridge。
// ====================================================

const MAX_ID_LENGTH = 512
const MAX_NAME_LENGTH = 255
const MAX_TOPIC_LENGTH = 2000
const MAX_TEXT_LENGTH = 16_000
const MAX_INVITEES = 50
const MAX_VIA_SERVERS = 20
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/

export type MatrixRoomValidationResult =
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; error: string }

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function checkString(
  value: unknown,
  field: string,
  max: number,
  options: { allowEmpty?: boolean; noControlChars?: boolean } = {},
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof value !== 'string') return { ok: false, error: `${field} 必须是字符串` }
  if (!options.allowEmpty && !value.trim()) return { ok: false, error: `${field} 不能为空` }
  if (value.length > max) return { ok: false, error: `${field} 过长` }
  if (options.noControlChars && CONTROL_CHARS.test(value)) {
    return { ok: false, error: `${field} 包含非法控制字符` }
  }
  return { ok: true, value }
}

function checkStringArray(
  value: unknown,
  field: string,
  maxItems: number,
  maxItemLength: number,
): { ok: true; value: string[] } | { ok: false; error: string } {
  if (!Array.isArray(value)) return { ok: false, error: `${field} 必须是字符串数组` }
  if (value.length > maxItems) return { ok: false, error: `${field} 数量过多` }
  const result: string[] = []
  for (const item of value) {
    const checked = checkString(item, field, maxItemLength, { noControlChars: true })
    if (!checked.ok) return checked
    result.push(checked.value)
  }
  return { ok: true, value: result }
}

function checkAllowedFields(input: Record<string, unknown>, allowed: readonly string[]): string | null {
  const allowedSet = new Set(allowed)
  for (const key of Object.keys(input)) {
    if (!allowedSet.has(key)) return `不支持的字段: ${key}`
  }
  return null
}

export function validateMatrixSendInput(input: unknown): MatrixRoomValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const invalid = checkAllowedFields(input, ['roomId', 'text'])
  if (invalid) return { ok: false, error: invalid }
  const roomId = checkString(input.roomId, 'roomId', MAX_ID_LENGTH, { noControlChars: true })
  if (!roomId.ok) return roomId
  const text = checkString(input.text, 'text', MAX_TEXT_LENGTH)
  if (!text.ok) return text
  return { ok: true, value: { roomId: roomId.value, text: text.value } }
}

export function validateMatrixInviteInput(input: unknown): MatrixRoomValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const invalid = checkAllowedFields(input, ['roomId', 'userId'])
  if (invalid) return { ok: false, error: invalid }
  const roomId = checkString(input.roomId, 'roomId', MAX_ID_LENGTH, { noControlChars: true })
  if (!roomId.ok) return roomId
  const userId = checkString(input.userId, 'userId', MAX_ID_LENGTH, { noControlChars: true })
  if (!userId.ok) return userId
  return { ok: true, value: { roomId: roomId.value, userId: userId.value } }
}

export function validateMatrixJoinRoomInput(input: unknown): MatrixRoomValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const invalid = checkAllowedFields(input, ['roomIdOrAlias', 'viaServers'])
  if (invalid) return { ok: false, error: invalid }
  const roomIdOrAlias = checkString(input.roomIdOrAlias, 'roomIdOrAlias', MAX_ID_LENGTH, { noControlChars: true })
  if (!roomIdOrAlias.ok) return roomIdOrAlias
  const value: Record<string, unknown> = { roomIdOrAlias: roomIdOrAlias.value }
  if (input.viaServers !== undefined) {
    const viaServers = checkStringArray(input.viaServers, 'viaServers', MAX_VIA_SERVERS, MAX_ID_LENGTH)
    if (!viaServers.ok) return viaServers
    value.viaServers = viaServers.value
  }
  return { ok: true, value }
}

export function validateMatrixCreateRoomInput(input: unknown): MatrixRoomValidationResult {
  if (!isPlainObject(input)) return { ok: false, error: '请求体必须是 JSON 对象' }
  const invalid = checkAllowedFields(input, ['name', 'invitees', 'alias', 'isPrivate', 'topic'])
  if (invalid) return { ok: false, error: invalid }
  const name = checkString(input.name, 'name', MAX_NAME_LENGTH)
  if (!name.ok) return name
  const value: Record<string, unknown> = { name: name.value }
  if (input.invitees !== undefined) {
    const invitees = checkStringArray(input.invitees, 'invitees', MAX_INVITEES, MAX_ID_LENGTH)
    if (!invitees.ok) return invitees
    value.invitees = invitees.value
  }
  if (input.alias !== undefined) {
    const alias = checkString(input.alias, 'alias', MAX_ID_LENGTH, { noControlChars: true })
    if (!alias.ok) return alias
    value.alias = alias.value
  }
  if (input.isPrivate !== undefined) {
    if (typeof input.isPrivate !== 'boolean') return { ok: false, error: 'isPrivate 必须是布尔值' }
    value.isPrivate = input.isPrivate
  }
  if (input.topic !== undefined) {
    const topic = checkString(input.topic, 'topic', MAX_TOPIC_LENGTH, { allowEmpty: true })
    if (!topic.ok) return topic
    value.topic = topic.value
  }
  return { ok: true, value }
}
