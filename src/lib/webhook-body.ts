// ====================================================
// Webhook 原始请求体大小上限（防止超大 payload 拖垮验签与解析）
// ====================================================

import { NextResponse } from 'next/server'

export const MAX_WEBHOOK_BODY_BYTES = 256 * 1024

export type RawWebhookBodyResult =
  | { ok: true; payload: string }
  | { ok: false; response: NextResponse }

export async function readWebhookBody(req: Request): Promise<RawWebhookBodyResult> {
  const declared = Number(req.headers.get('content-length') || 0)
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BODY_BYTES) {
    return { ok: false, response: NextResponse.json({ error: '请求体过大' }, { status: 413 }) }
  }
  const reader = req.body?.getReader()
  if (!reader) return { ok: true, payload: '' }
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > MAX_WEBHOOK_BODY_BYTES) {
        await reader.cancel().catch(() => {})
        return { ok: false, response: NextResponse.json({ error: '请求体过大' }, { status: 413 }) }
      }
      chunks.push(value)
    }
  } catch {
    return { ok: false, response: NextResponse.json({ error: '读取请求体失败' }, { status: 400 }) }
  }
  const merged = new Uint8Array(total)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return { ok: true, payload: new TextDecoder().decode(merged) }
}
