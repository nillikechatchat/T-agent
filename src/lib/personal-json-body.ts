import { NextResponse } from 'next/server'
import { readJsonBody } from '@/lib/json-body'

export const MAX_PERSONAL_BODY_BYTES = 128 * 1024

export type PersonalBodyResult<T> =
  | { ok: true; body: T }
  | { ok: false; response: NextResponse }

/**
 * Personal 写路由专用请求体解析：
 * - 空 body 回退为空对象（兼容大量“字段全部可选”的 personal 写接口）
 * - 畸形 JSON → 400
 * - 超过 128KB → 413
 */
export async function readPersonalJsonBody<T = Record<string, unknown>>(
  req: Request,
): Promise<PersonalBodyResult<T>> {
  if (!req.body) {
    return { ok: true, body: {} as T }
  }
  const parsed = await readJsonBody<T>(req, MAX_PERSONAL_BODY_BYTES)
  if (!parsed.ok) return parsed
  return { ok: true, body: parsed.body }
}
