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

/**
 * 解析请求体 JSON。
 * - 畸形 JSON / 空 body → 返回 400 响应，不抛异常
 * - 非对象（数组、字符串、数字）→ 同样返回 400
 */
export async function readJsonBody<T = Record<string, unknown>>(
  req: Request
): Promise<JsonBodyResult<T>> {
  let parsed: unknown
  try {
    parsed = await req.json()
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
