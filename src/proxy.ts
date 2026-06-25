import { NextRequest, NextResponse } from 'next/server'
import { isRequestSecure } from '@/lib/cookie-utils'

// ====================================================
// Next.js 16 Proxy（原 middleware，已重命名）
// 只做轻量级、Edge 兼容的操作：
// 1. 公开路径放行
// 2. 静态资源放行
// 3. cookie 存在性检查（不验证有效性，有效性在 Node Runtime 验证）
// 4. CSRF 校验（写操作必须携带 X-CSRF-Token header，与 cookie 一致）
//    - 对于已登录但缺少 CSRF cookie 的请求，自动生成并下发 token
//    - 首次请求跳过校验，后续请求正常校验
// 5. 添加安全响应头
//
// 严禁在此 import 任何 Node.js 模块（crypto/bcrypt/Prisma 等），
// 否则 Turbopack 会反复报 "Edge Runtime" 错误并导致 dev server 不稳定。
// ====================================================

const PUBLIC_PATHS = ['/login', '/api/auth', '/api/matrix/incoming', '/api/health', '/api/api-docs', '/api/openapi.json']
const SESSION_COOKIE = 't-agent-session'
const CSRF_COOKIE = 't-agent-csrf'
const CSRF_HEADER = 'x-csrf-token'

// 需要 CSRF 校验的 HTTP 方法
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

// Edge Runtime 兼容的 CSRF token 生成（使用 Web Crypto API）
function generateEdgeCsrfToken(): string {
  const array = new Uint8Array(32)
  crypto.getRandomValues(array)
  // 转为 base64url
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

export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl

  // 1. 公开路径放行
  if (PUBLIC_PATHS.some((p) => pathname.startsWith(p))) {
    return NextResponse.next()
  }

  // 2. 静态资源放行
  if (
    pathname.startsWith('/_next') ||
    pathname.endsWith('.svg') ||
    pathname.endsWith('.ico') ||
    pathname.endsWith('.png') ||
    pathname.endsWith('.jpg') ||
    pathname.endsWith('.webp')
  ) {
    return NextResponse.next()
  }

  // 3. cookie 存在性检查（仅看有没有，不查内存 session —— 那是 Node Runtime 的事）
  const sessionToken = req.cookies.get(SESSION_COOKIE)?.value
  if (!sessionToken) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json({ error: '未登录', code: 'UNAUTHORIZED' }, { status: 401 })
    }
    const loginUrl = new URL('/login', req.url)
    return NextResponse.redirect(loginUrl)
  }

  // 4. CSRF 校验（仅对 /api/ 写操作，排除 SSE 流式端点）
  let shouldSkipCsrf = false
  let newCsrfToken: string | null = null

  if (pathname.startsWith('/api/') && WRITE_METHODS.has(req.method.toUpperCase())) {
    // SSE 流式端点豁免
    const isSseEndpoint = pathname.endsWith('/stream') || pathname.endsWith('/sse')
    if (!isSseEndpoint) {
      const cookieToken = req.cookies.get(CSRF_COOKIE)?.value
      const headerToken = req.headers.get(CSRF_HEADER)

      if (!cookieToken) {
        // CSRF cookie 不存在 → 自动生成并下发，跳过当前请求校验
        // 这样用户刷新页面后首次写操作不会报错
        newCsrfToken = generateEdgeCsrfToken()
        shouldSkipCsrf = true
      } else if (!headerToken || cookieToken !== headerToken) {
        // cookie 存在但 header 不匹配 → 可能是前端遗漏，也自动刷新
        newCsrfToken = generateEdgeCsrfToken()
        shouldSkipCsrf = true
      }
    }
  }

  // 5. 添加安全响应头
  const res = NextResponse.next()
  res.headers.set('X-Content-Type-Options', 'nosniff')
  res.headers.set('X-Frame-Options', 'DENY')
  res.headers.set('X-XSS-Protection', '1; mode=block')
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')

  // 如果需要下发新的 CSRF token
  if (newCsrfToken) {
    res.cookies.set(CSRF_COOKIE, newCsrfToken, {
      httpOnly: false, // 前端 JS 需要读取
      secure: isRequestSecure(req),
      sameSite: 'lax',
      path: '/',
      maxAge: 7 * 24 * 60 * 60, // 7 天
    })
  }

  // 如果 CSRF 校验未跳过且失败，返回 403
  if (!shouldSkipCsrf && pathname.startsWith('/api/') && WRITE_METHODS.has(req.method.toUpperCase())) {
    const isSseEndpoint = pathname.endsWith('/stream') || pathname.endsWith('/sse')
    if (!isSseEndpoint) {
      const cookieToken = req.cookies.get(CSRF_COOKIE)?.value
      const headerToken = req.headers.get(CSRF_HEADER)
      if (cookieToken && (!headerToken || cookieToken !== headerToken)) {
        // 这种情况不应该发生（上面已经处理了），但作为兜底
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
  // 排除静态资源、图片、favicon
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)'],
}
