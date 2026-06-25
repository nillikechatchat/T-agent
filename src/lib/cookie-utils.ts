// ====================================================
// Cookie 安全工具
// 解决问题：NODE_ENV=production 下固定 secure: true，
// 但用户通过 HTTP（反向代理未终止 TLS / 内网部署）访问时，
// 浏览器不会回传 Secure cookie，导致 session 永久丢失 → 登录循环。
//
// 策略：只有当请求真正通过 HTTPS 到达时才设置 secure: true。
// 判断依据（按优先级）：
//   1. X-Forwarded-Proto: https（反向代理终止 TLS 时透传）
//   2. req.url 以 https:// 开头（直连 HTTPS）
//   3. NODE_ENV=production 且无反向代理头时，仍设为 true（保守安全默认）
// ====================================================

import { NextRequest, NextResponse } from 'next/server'

/**
 * 判断请求是否为 HTTPS（或经反向代理终止 TLS）
 */
export function isRequestSecure(req: NextRequest | Request): boolean {
  // 1. 反向代理（Nginx/Caddy）透传的真实协议
  const xfp = req.headers.get('x-forwarded-proto')
  if (xfp) {
    return xfp.toLowerCase().split(',')[0].trim() === 'https'
  }
  // 2. 直连 HTTPS（NextRequest.url 包含协议）
  if (req.url?.startsWith('https://')) return true
  if (req.url?.startsWith('http://')) return false
  // 3. 兜底：生产环境保守设为 true（宁可丢 cookie 也不降级安全）
  return process.env.NODE_ENV === 'production'
}

/**
 * 计算应使用的 cookie secure 属性值
 * 在 cookie 设置处直接调用：secure: getCookieSecure(req)
 */
export function getCookieSecure(req: NextRequest | Request): boolean {
  return isRequestSecure(req)
}

/**
 * 在响应上设置 session cookie（统一封装）
 * 避免每个路由重复写 cookie 选项，且自动适配 HTTP/HTTPS 部署
 */
export function setSessionCookie(
  res: NextResponse,
  token: string,
  req: NextRequest | Request,
  options?: { maxAge?: number; sameSite?: 'lax' | 'strict' | 'none' }
): NextResponse {
  res.cookies.set('t-agent-session', token, {
    httpOnly: true,
    secure: getCookieSecure(req),
    sameSite: options?.sameSite ?? 'lax',
    maxAge: options?.maxAge ?? 8 * 3600,
    path: '/',
  })
  return res
}
