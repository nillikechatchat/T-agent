import { NextRequest, NextResponse } from 'next/server'
import { isRequestSecure } from '@/lib/cookie-utils'
import { resolveClientIp } from '@/lib/client-ip'

// ====================================================
// Next.js Middleware（全局入口）
// Edge Runtime 兼容，只做轻量级检查：
// 1. 公开路径 / 静态资源放行
// 2. API 路由必须携带 session cookie（有效性由具体路由的 requireSession 二次校验）
// 3. 写操作 CSRF 校验
// 4. 安全响应头
// 5. 高危接口限流兜底
//
// 注意：此处不访问 Prisma/Node 模块，避免 Edge Runtime 不兼容。
// ====================================================

const PUBLIC_PATHS = [
  '/welcome',
  '/login',
  '/pricing',
  '/api/account/download/file',
  '/robots.txt',
  '/sitemap.xml',
  '/manifest.webmanifest',
  '/sw.js',
  '/api/public/plans',
  '/api/matrix/incoming',
  '/api/health',
]

const SESSION_COOKIE = 't-agent-session'
const CSRF_COOKIE = 't-agent-csrf'
const CSRF_HEADER = 'x-csrf-token'
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const REQUEST_START_HEADER = 'x-tagent-request-start'

// ====================================================
// 路由分层
// 1. PUBLIC_PATHS：完全公开（登录页、健康检查、文档）
// 2. EXTERNAL_AUTH_PATHS：外部系统调用，自带独立鉴权（共享密钥 / Bearer token / 签名）
//    不依赖浏览器 cookie，因此既不需要 session，也不需要 CSRF
// 3. 其余 /api/：必须携带 session cookie，写操作额外强制 CSRF
//
// 注意：以下列表一律「精确匹配」或「按路径段前缀匹配」，
// 避免 /api/auth/otp 这类前缀把 otp/enable、otp/disable 等已登录路由一并豁免。
// ====================================================
const EXTERNAL_AUTH_PATHS = [
  '/api/matrix/incoming',
  '/api/a2a/agent.json',
  '/api/payments/stripe/webhook',
  '/api/payments/alipay/notify',
  '/api/payments/wechat/notify',
]

// 按路径段前缀匹配（覆盖 /api/a2a/tasks 与 /api/a2a/tasks/{id}）
const EXTERNAL_AUTH_PREFIXES = ['/api/a2a/tasks']

// 登录前流程（尚未建立 session，只能靠自身凭据校验）
const PRE_AUTH_PATHS = [
  '/api/auth/login',
  '/api/auth/register',
  '/api/auth/otp',
  '/api/auth/otp/recover',
  '/api/auth/status',
]

function matchesExact(pathname: string, list: string[]): boolean {
  return list.includes(pathname)
}

function matchesSegmentPrefix(pathname: string, list: string[]): boolean {
  return list.some((p) => pathname === p || pathname.startsWith(`${p}/`))
}

/** 外部系统回调入口（自带签名/密钥/Bearer 鉴权） */
function isExternalAuthPath(pathname: string): boolean {
  // Personal webhook 回调使用 HMAC 签名校验
  if (pathname.endsWith('/personal/webhooks/receive')) return true
  return matchesExact(pathname, EXTERNAL_AUTH_PATHS) || matchesSegmentPrefix(pathname, EXTERNAL_AUTH_PREFIXES)
}

/** 登录前流程：无需 session，也不做 CSRF（浏览器尚无 token） */
function isPreAuthPath(pathname: string): boolean {
  return matchesExact(pathname, PRE_AUTH_PATHS)
}

/** CSRF 豁免：外部回调、登录前流程、SSE 流式端点 */
function isCsrfExempt(pathname: string): boolean {
  if (isExternalAuthPath(pathname) || isPreAuthPath(pathname)) return true
  // SSE 流式端点：请求体为自定义 JSON，浏览器无法用简单表单跨站伪造
  if (pathname.endsWith('/stream') || pathname.endsWith('/sse')) return true
  return false
}

function isCsrfRequired(pathname: string, method: string): boolean {
  if (!pathname.startsWith('/api/')) return false
  if (!WRITE_METHODS.has(method.toUpperCase())) return false
  return !isCsrfExempt(pathname)
}

function isCsrfValid(req: NextRequest): boolean {
  const cookieToken = req.cookies.get(CSRF_COOKIE)?.value
  const headerToken = req.headers.get(CSRF_HEADER)
  return Boolean(cookieToken && headerToken && cookieToken === headerToken)
}

// 需要额外限流兜底的高危接口（路径前缀）
const RATE_LIMITED_PATHS = [
  '/api/conversations/',
  '/api/group-chat/',
  '/api/mcp/call',
  '/api/workflows/run',
  '/api/tasks/',
  '/api/chat/upload',
  '/api/agents/batch',
]

// 内存限流窗口（仅单实例生效；多实例生产环境建议换 Redis）
const rateLimitMap = new Map<string, { count: number; resetAt: number }>()
const RATE_LIMIT_MAX = 60
const RATE_LIMIT_WINDOW_MS = 60_000

function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.some((p) => pathname.startsWith(p))
}

function isStaticAsset(pathname: string): boolean {
  return (
    pathname.startsWith('/_next') ||
    pathname.endsWith('.svg') ||
    pathname.endsWith('.ico') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.jpg') ||
    pathname.endsWith('.jpeg') ||
    pathname.endsWith('.webp')
  )
}

function generateEdgeCsrfToken(): string {
  const array = new Uint8Array(32)
  crypto.getRandomValues(array)
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
  let result = ''
  for (let i = 0; i < array.length; i += 3) {
    const b1 = array[i]
    const b2 = i + 1 < array.length ? array[i + 1] : 0
    const b3 = i + 2 < array.length ? array[i + 2] : 0
    result += chars[(b1 >> 2) & 0x3F]
    result += chars[((b1 << 4) | (b2 >> 4)) & 0x3F]
    if (i + 1 < array.length) result += chars[((b2 << 2) | (b3 >> 6)) & 0x3F]
    if (i + 2 < array.length) result += chars[b3 & 0x3F]
  }
  return result
}

/** 在响应上下发新的 CSRF cookie（Double Submit Cookie，需前端 JS 可读） */
function setCsrfCookieOn(res: NextResponse, req: NextRequest): void {
  res.cookies.set(CSRF_COOKIE, generateEdgeCsrfToken(), {
    httpOnly: false,
    secure: isRequestSecure(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60,
  })
}

function getClientIp(req: NextRequest): string {
  return resolveClientIp(req, 'anonymous')
}

function checkRateLimit(req: NextRequest): boolean {
  const pathname = req.nextUrl.pathname
  if (!RATE_LIMITED_PATHS.some((p) => pathname.startsWith(p))) return true
  // SSE 流式端点不限流（避免中断长连接）
  if (pathname.endsWith('/stream') || pathname.endsWith('/sse')) return true

  const key = `${getClientIp(req)}:${pathname}`
  const now = Date.now()
  const entry = rateLimitMap.get(key)
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS })
    return true
  }
  entry.count++
  return entry.count <= RATE_LIMIT_MAX
}

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  const requestStartedAt = Date.now()
  const hasBearerToken = /^Bearer\s+\S+/i.test(req.headers.get('authorization') || '')

  // 1. 公开路径 / 静态资源放行
  if (isPublicPath(pathname) || isStaticAsset(pathname)) {
    return NextResponse.next()
  }

  // 2. API 路由必须携带 session cookie
  //    例外：外部系统回调（自带签名/密钥鉴权）与登录前流程
  if (pathname.startsWith('/api/')) {
    const skipSession = isExternalAuthPath(pathname) || isPreAuthPath(pathname) || hasBearerToken
    if (!skipSession) {
      const sessionToken = req.cookies.get(SESSION_COOKIE)?.value
      if (!sessionToken) {
        return NextResponse.json(
          { error: '未登录或会话已过期', code: 'UNAUTHORIZED' },
          { status: 401 }
        )
      }
    }

    // 3. 高危接口限流兜底
    if (!checkRateLimit(req)) {
      return NextResponse.json(
        { error: '请求过于频繁，请稍后再试', code: 'RATE_LIMITED' },
        { status: 429 }
      )
    }
  } else {
    // 非 API 页面路由：未登录访客先进入公开落地页（营销优先），
    // 携带 from 参数，登录后可回到原目标页面。
    const sessionToken = req.cookies.get(SESSION_COOKIE)?.value
    if (!sessionToken) {
      const welcomeUrl = new URL('/welcome', req.url)
      // 保留路径与查询参数（单页工作台使用 /?view=settings 这类深层链接）
      const from = `${pathname}${req.nextUrl.search}`
      if (from !== '/') welcomeUrl.searchParams.set('from', from)
      return NextResponse.redirect(welcomeUrl)
    }
  }

  // 4. CSRF 校验（仅对需要保护的 /api/ 写操作）
  //    强制校验：cookie 与 header 必须同时存在且一致。
  //    缺失 token 时下发新 token 并返回 403，引导前端携带后重试，
  //    避免出现「无 token 即放行」的 CSRF 绕过。
  // Bearer token 由调用方显式携带，不会被浏览器自动附加，因此不适用 cookie CSRF；
  // requireSession 在检测到 Bearer 时只按 Token 鉴权，不会回落到 cookie。
  if (!hasBearerToken && isCsrfRequired(pathname, req.method) && !isCsrfValid(req)) {
    return rejectCsrf(req)
  }

  // 5. 安全响应头
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set(REQUEST_START_HEADER, String(requestStartedAt))
  const res = NextResponse.next({ request: { headers: requestHeaders } })
  res.headers.set('X-Content-Type-Options', 'nosniff')
  res.headers.set('X-Frame-Options', 'DENY')
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  res.headers.set('X-DNS-Prefetch-Control', 'off')
  if (isRequestSecure(req)) {
    res.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains')
  }

  return res
}

/** CSRF 校验失败：返回 403，并在缺少 cookie 时下发新 token 引导前端重试 */
function rejectCsrf(req: NextRequest): NextResponse {
  const res = NextResponse.json(
    { error: 'CSRF token 缺失或无效，请重试', code: 'CSRF_INVALID' },
    { status: 403 }
  )
  if (!req.cookies.get(CSRF_COOKIE)?.value) {
    setCsrfCookieOn(res, req)
  }
  res.headers.set('X-Content-Type-Options', 'nosniff')
  res.headers.set('X-Frame-Options', 'DENY')
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  res.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  res.headers.set('Cross-Origin-Opener-Policy', 'same-origin')
  res.headers.set('X-DNS-Prefetch-Control', 'off')
  return res
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|_next/webpack-hmr|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)'],
}
