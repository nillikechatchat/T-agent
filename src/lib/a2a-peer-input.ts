// ====================================================
// A2A Peer 输入校验（防止通过 agentCardUrl 发起 SSRF）
//
// 消费方：POST /api/a2a/peers
// 目标：仅允许公网 HTTP(S) Agent Card 地址，校验字段类型与体积。
// ====================================================

import { isSSRFSafe } from '@/lib/crypto'

const MAX_NAME_LENGTH = 120
const MAX_URL_LENGTH = 2000

export interface A2APeerInput {
  name: string
  agentCardUrl: string
  autoDiscover: boolean
}

export type A2APeerValidationResult = { ok: true; value: A2APeerInput } | { ok: false; error: string }

export function validateA2APeerInput(input: unknown): A2APeerValidationResult {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: '请求体必须是 JSON 对象' }
  }
  const body = input as Record<string, unknown>
  const allowed = new Set(['name', 'agentCardUrl', 'autoDiscover'])
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { ok: false, error: `不支持的字段: ${key}` }
  }
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.length > MAX_NAME_LENGTH) {
    return { ok: false, error: 'name 必填且不超过 120 字符' }
  }
  if (typeof body.agentCardUrl !== 'string' || !body.agentCardUrl ||
      body.agentCardUrl.length > MAX_URL_LENGTH || !isSSRFSafe(body.agentCardUrl)) {
    return { ok: false, error: 'agentCardUrl 不合法或指向受限地址' }
  }
  if (body.autoDiscover !== undefined && typeof body.autoDiscover !== 'boolean') {
    return { ok: false, error: 'autoDiscover 必须是布尔值' }
  }
  return {
    ok: true,
    value: {
      name: body.name.trim(),
      agentCardUrl: body.agentCardUrl,
      autoDiscover: body.autoDiscover ?? true,
    },
  }
}
