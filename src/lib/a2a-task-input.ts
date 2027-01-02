export const MAX_A2A_JSON_BODY_BYTES = 64 * 1024
export const MAX_A2A_TEXT_LENGTH = 20_000
export const MAX_A2A_PARTS = 100
export const MAX_A2A_MESSAGE_ID_LENGTH = 128

export interface A2ATaskTextInput {
  messageId: string
  role: 'user' | 'agent'
  text: string
}

export type A2ATaskTextResult =
  | { ok: true; value: A2ATaskTextInput }
  | { ok: false; error: string }

export function parseA2ATaskText(body: unknown): A2ATaskTextResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, error: '无效的请求体' }
  }
  const record = body as Record<string, unknown>
  const jsonRpcId = record.id || `req_${Date.now()}`
  const rpcParams = record.method ? record : { params: record }
  const taskData = (record.result !== undefined ? rpcParams : record) as Record<string, unknown>
  const rawMessage = taskData.params
    ? (taskData.params as Record<string, unknown>).message
    : taskData.message || taskData
  if (!rawMessage || typeof rawMessage !== 'object' || Array.isArray(rawMessage)) {
    return { ok: false, error: '消息格式无效' }
  }
  const message = rawMessage as Record<string, unknown>
  const rawMessageId = message.messageId
  const messageId =
    typeof rawMessageId === 'string' &&
    rawMessageId.trim() &&
    rawMessageId.length <= MAX_A2A_MESSAGE_ID_LENGTH
      ? rawMessageId
      : `msg_${Date.now()}`

  const parts = Array.isArray(message.parts) ? message.parts : []
  if (parts.length > MAX_A2A_PARTS) {
    return { ok: false, error: `消息分片不能超过 ${MAX_A2A_PARTS} 个` }
  }
  const texts: string[] = []
  let totalLength = 0
  for (const part of parts) {
    if (!part || typeof part !== 'object' || Array.isArray(part)) {
      return { ok: false, error: '消息分片格式无效' }
    }
    const candidate = (part as Record<string, unknown>).text
    if (candidate === undefined || candidate === null) continue
    if (typeof candidate !== 'string') return { ok: false, error: '消息分片文本格式无效' }
    totalLength += candidate.length
    if (totalLength > MAX_A2A_TEXT_LENGTH) {
      return { ok: false, error: `消息文本不能超过 ${MAX_A2A_TEXT_LENGTH} 字符` }
    }
    texts.push(candidate)
  }
  if (texts.length === 0 && typeof message.text === 'string') {
    if (message.text.length > MAX_A2A_TEXT_LENGTH) {
      return { ok: false, error: `消息文本不能超过 ${MAX_A2A_TEXT_LENGTH} 字符` }
    }
    texts.push(message.text)
  }

  return {
    ok: true,
    value: {
      messageId,
      role: message.role === 'agent' ? 'agent' : 'user',
      text: texts.join('\n\n'),
    },
  }
}
