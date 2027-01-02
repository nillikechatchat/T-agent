// ====================================================
// 请求体 JSON 解析（统一错误处理）
//
// 背景：约 70 个写路由直接 `await req.json()`，客户端发来畸形 JSON
// （或空 body）时会抛出 SyntaxError，被框架兜底成 500 Internal Server Error，
// 对用户而言是「服务器错误」，实际应是 400「请求体格式错误」。
//
// 用法：
//   const parsed = await readJsonBody<{ name?: string }>(req)
//   if (!parsed.ok) return parsed.response
//   const { name } = parsed.body
// ====================================================

import { NextResponse } from 'next/server'

export type JsonBodyResult<T> =
  | { ok: true; body: T }
  | { ok: false; response: NextResponse }

/** 默认请求体上限 2MB，防止超大 JSON 拖垮解析与后续 LLM 调用。 */
export const DEFAULT_JSON_BODY_LIMIT = 2 * 1024 * 1024

/**
 * 解析请求体 JSON。
 * - 畸形 JSON / 空 body → 返回 400 响应，不抛异常
 * - 非对象（数组、字符串、数字）→ 同样返回 400
 * - 超过 maxBytes → 返回 413，避免内存放大
 */
export async function readJsonBody<T = Record<string, unknown>>(
  req: Request,
  maxBytes: number = DEFAULT_JSON_BODY_LIMIT
): Promise<JsonBodyResult<T>> {
  const declaredLength = Number(req.headers.get('content-length') || 0)
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: `请求体过大（上限 ${Math.floor(maxBytes / 1024)}KB）` },
        { status: 413 }
      ),
    }
  }
  // 没有请求体时不能伪装成空对象，否则会让调用方绕过“content 必填”等校验。
  if (!req.body) {
    return {
      ok: false,
      response: NextResponse.json({ error: '请求体格式错误' }, { status: 400 }),
    }
  }
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        return {
          ok: false,
          response: NextResponse.json(
            { error: `请求体过大（上限 ${Math.floor(maxBytes / 1024)}KB）` },
            { status: 413 }
          ),
        }
      }
      chunks.push(value)
    }
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: '读取请求体失败' }, { status: 400 }),
    }
  }
  let parsed: unknown
  try {
    const bytes = new Uint8Array(total)
    let offset = 0
    for (const chunk of chunks) {
      bytes.set(chunk, offset)
      offset += chunk.byteLength
    }
    const text = new TextDecoder().decode(bytes)
    if (!text.trim()) {
      return { ok: false, response: NextResponse.json({ error: '请求体格式错误' }, { status: 400 }) }
    }
    parsed = JSON.parse(text)
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: '请求体格式错误' }, { status: 400 }),
    }
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      ok: false,
      response: NextResponse.json({ error: '请求体必须是 JSON 对象' }, { status: 400 }),
    }
  }
  return { ok: true, body: parsed as T }
}
