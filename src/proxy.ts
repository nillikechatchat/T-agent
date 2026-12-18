import { NextRequest, NextResponse } from 'next/server'
import { isRequestSecure } from '@/lib/cookie-utils'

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
  '/login',
  '/api/auth',
  '/api/matrix/incoming',
  '/api/health',
  '/api/api-docs',
  '/api/openapi.json',
  '/api/route',
]

const SESSION_COOKIE = 't-agent-session'
const CSRF_COOKIE = 't-agent-csrf'
const CSRF_HEADER = 'x-csrf-token'
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])
const REQUEST_START_HEADER = 'x-tagent-request-start'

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

function getClientIp(req: NextRequest): string {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.headers.get('x-real-ip') ?? 'anonymous'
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

  // 1. 公开路径 / 静态资源放行
  if (isPublicPath(pathname) || isStaticAsset(pathname)) {
    return NextResponse.next()
  }

  // 2. API 路由必须携带 session cookie
  if (pathname.startsWith('/api/')) {
    const sessionToken = req.cookies.get(SESSION_COOKIE)?.value
    if (!sessionToken) {
      return NextResponse.json(
        { error: '未登录或会话已过期', code: 'UNAUTHORIZED' },
        { status: 401 }
      )
    }

    // 3. 高危接口限流兜底
    if (!checkRateLimit(req)) {
      return NextResponse.json(
        { error: '请求过于频繁，请稍后再试', code: 'RATE_LIMITED' },
        { status: 429 }
      )
    }
  } else {
    // 非 API 页面路由：无 cookie 重定向到登录页
    const sessionToken = req.cookies.get(SESSION_COOKIE)?.value
    if (!sessionToken) {
      const loginUrl = new URL('/login', req.url)
      return NextResponse.redirect(loginUrl)
    }
  }

  // 4. CSRF 校验（仅对 /api/ 写操作，排除 SSE 流式端点）
  let newCsrfToken: string | null = null
  let shouldSkipCsrf = false

  if (pathname.startsWith('/api/') && WRITE_METHODS.has(req.method.toUpperCase())) {
    const isSseEndpoint = pathname.endsWith('/stream') || pathname.endsWith('/sse')
    if (!isSseEndpoint) {
      const cookieToken = req.cookies.get(CSRF_COOKIE)?.value
      const headerToken = req.headers.get(CSRF_HEADER)

      if (!cookieToken) {
        newCsrfToken = generateEdgeCsrfToken()
        shouldSkipCsrf = true
      } else if (!headerToken || cookieToken !== headerToken) {
        newCsrfToken = generateEdgeCsrfToken()
        shouldSkipCsrf = true
      }
    }
  }

  // 5. 安全响应头
  const requestHeaders = new Headers(req.headers)
  requestHeaders.set(REQUEST_START_HEADER, String(requestStartedAt))
  const res = NextResponse.next({ request: { headers: requestHeaders } })
  res.headers.set('X-Content-Type-Options', 'nosniff')
  res.headers.set('X-Frame-Options', 'DENY')
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')

  if (newCsrfToken) {
    res.cookies.set(CSRF_COOKIE, newCsrfToken, {
      httpOnly: false,
      secure: isRequestSecure(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60,
    })
  }

  // 兜底的 CSRF 拒绝
  if (
    !shouldSkipCsrf &&
    pathname.startsWith('/api/') &&
    WRITE_METHODS.has(req.method.toUpperCase())
  ) {
    const isSseEndpoint = pathname.endsWith('/stream') || pathname.endsWith('/sse')
    if (!isSseEndpoint) {
      const cookieToken = req.cookies.get(CSRF_COOKIE)?.value
      const headerToken = req.headers.get(CSRF_HEADER)
      if (cookieToken && (!headerToken || cookieToken !== headerToken)) {
        return NextResponse.json(
          { error: 'CSRF token 缺失或无效', code: 'CSRF_INVALID' },
          { status: 403 }
        )
      }
    }
  }

  return res
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|_next/webpack-hmr|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)'],
}
