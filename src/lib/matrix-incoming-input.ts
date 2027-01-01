// ====================================================
// Matrix Bridge 回调消息校验
//
// 消费方：POST /api/matrix/incoming
// 目标：防止畸形或超大外部消息进入 LLM 与收件箱，同时避免非法时间戳写入。
// ====================================================

const MAX_ID_LENGTH = 512
const MAX_NAME_LENGTH = 255
const MAX_TEXT_LENGTH = 16_000
const MAX_TIMESTAMP_MS = 4_102_444_800_000 // 2100-01-01
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export interface MatrixIncomingInput {
  bridgeEventId?: string
  eventId?: string
  roomId: string
  roomAlias?: string | null
  sender?: string
  senderDisplayName?: string | null
  senderAvatarUrl?: string | null
  body: string
  msgtype?: string
  originServerTs?: number
  fromExternal?: boolean
}

export type MatrixIncomingValidationResult =
  | { ok: true; value: MatrixIncomingInput }
  | { ok: false; error: string }

function checkOptionalString(
  value: unknown,
  field: string,
  max: number,
): { ok: true; value: string | undefined } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, value: undefined }
  if (typeof value !== 'string') return { ok: false, error: `${field} 必须是字符串` }
  if (value.length > max) return { ok: false, error: `${field} 过长` }
  return { ok: true, value }
}

export function validateMatrixIncomingInput(input: unknown): MatrixIncomingValidationResult {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const body = input as Record<string, unknown>
  if (typeof body.roomId !== 'string' || !body.roomId.trim() || body.roomId.length > MAX_ID_LENGTH) {
    return { ok: false, error: 'roomId 无效' }
  }
  if (typeof body.body !== 'string' || !body.body.trim()) {
    return { ok: false, error: 'body 无效' }
  }
  if (body.body.length > MAX_TEXT_LENGTH) return { ok: false, error: '消息内容过长' }
  if (CONTROL_CHARS.test(body.body)) return { ok: false, error: '消息内容包含非法控制字符' }

  const result: MatrixIncomingInput = { roomId: body.roomId, body: body.body }
  for (const [field, max] of [
    ['bridgeEventId', MAX_ID_LENGTH],
    ['eventId', MAX_ID_LENGTH],
    ['roomAlias', MAX_ID_LENGTH],
    ['sender', MAX_ID_LENGTH],
    ['senderDisplayName', MAX_NAME_LENGTH],
    ['senderAvatarUrl', 2000],
    ['msgtype', 100],
  ] as const) {
    const checked = checkOptionalString(body[field], field, max)
    if (!checked.ok) return checked
    if (checked.value !== undefined) {
      ;(result as unknown as Record<string, unknown>)[field] = checked.value
    }
  }
  if (body.originServerTs !== undefined && body.originServerTs !== null) {
    const ts = body.originServerTs
    if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0 || ts > MAX_TIMESTAMP_MS) {
      return { ok: false, error: 'originServerTs 无效' }
    }
    result.originServerTs = ts
  }
  if (body.fromExternal !== undefined) {
    if (typeof body.fromExternal !== 'boolean') return { ok: false, error: 'fromExternal 必须是布尔值' }
    result.fromExternal = body.fromExternal
  }
  return { ok: true, value: result }
}
