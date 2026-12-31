// ====================================================
// CSRF 防护（Double Submit Cookie 模式）
// 适用于 SameSite cookie 无法覆盖的场景
// 工作原理：
// 1. 登录成功时下发 csrf-token cookie（非 HttpOnly，JS 可读）
// 2. 前端发起写请求时，在 X-CSRF-Token header 中携带该 token
// 3. 服务端校验 cookie 中的 token 与 header 中的 token 是否一致
// ====================================================

import { NextRequest, NextResponse } from 'next/server'
import { randomBytes, timingSafeEqual } from 'crypto'
import { isRequestSecure } from '@/lib/cookie-utils'

// CSRF token cookie 名称
export const CSRF_COOKIE = 't-agent-csrf'
export const CSRF_HEADER = 'x-csrf-token'

// 生成 CSRF token（32 字节随机数，base64 编码）
export function generateCsrfToken(): string {
  return randomBytes(32).toString('base64url')
}

// 常量时间比较，避免时序攻击
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  try {
    return timingSafeEqual(Buffer.from(a), Buffer.from(b))
  } catch {
    return false
  }
}

/**
 * 校验 CSRF token（Double Submit Cookie）
 *
 * 注意：全局强制校验已在 `src/proxy.ts` 完成（覆盖所有 /api/ 写操作）。
 * 本函数仅供个别绕过 proxy 的路由（如独立服务、脚本调用）显式复用，
 * 常规 API 路由无需重复调用。
 *
 * @returns 校验通过返回 null，否则返回可直接下发的 403 响应
 */
export function validateCsrf(req: NextRequest): NextResponse | null {
  const method = req.method.toUpperCase()
  // 安全方法不校验
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return null
  }

  const cookieToken = req.cookies.get(CSRF_COOKIE)?.value
  const headerToken = req.headers.get(CSRF_HEADER)

  // 两者都必须存在且一致
  if (!cookieToken || !headerToken) {
    return NextResponse.json(
      { error: '缺少 CSRF token', code: 'CSRF_MISSING' },
      { status: 403 }
    )
  }

  if (!safeEqual(cookieToken, headerToken)) {
    return NextResponse.json(
      { error: 'CSRF token 无效', code: 'CSRF_INVALID' },
      { status: 403 }
    )
  }

  return null
}

/**
 * 设置 CSRF cookie 到响应
 * 登录成功时调用
 * @param response 响应对象
 * @param token CSRF token
 * @param req 可选，传入则按请求协议智能判断 secure（适配 HTTP 部署），不传则退回 NODE_ENV
 */
export function setCsrfCookie(
  response: NextResponse,
  token: string,
  req?: NextRequest | Request
): NextResponse {
  const secure = req
    ? isRequestSecure(req)
    : process.env.NODE_ENV === 'production'
  response.cookies.set(CSRF_COOKIE, token, {
    httpOnly: false, // 前端 JS 需要读取
    secure,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60, // 7 天
  })
  return response
}
