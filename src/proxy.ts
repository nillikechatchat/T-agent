import { NextRequest, NextResponse } from 'next/server'

// ====================================================
// Next.js 16 Proxy（原 middleware，已重命名）
// 只做轻量级、Edge 兼容的操作：
// 1. 公开路径放行（含 /api/matrix/incoming —— bridge 回调入口，
//    其鉴权下沉到该路由本身：校验 source IP 是 localhost 或共享 secret header）
// 2. 静态资源放行
// 3. cookie 存在性检查（不验证有效性，有效性在 Node Runtime 验证）
// 4. 添加安全响应头
//
// 严禁在此 import 任何 Node.js 模块（crypto/bcrypt/Prisma 等），
// 否则 Turbopack 会反复报 "Edge Runtime" 错误并导致 dev server 不稳定。
// Session 的真实性验证下沉到各 API 路由（Node.js Runtime）。
// ====================================================

const PUBLIC_PATHS = ['/login', '/api/auth', '/api/matrix/incoming']
const SESSION_COOKIE = 't-agent-session'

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

  // 4. 添加安全响应头（所有后续请求都加）
  const res = NextResponse.next()
  res.headers.set('X-Content-Type-Options', 'nosniff')
  res.headers.set('X-Frame-Options', 'DENY')
  res.headers.set('X-XSS-Protection', '1; mode=block')
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  return res
}

export const config = {
  // 排除静态资源、图片、favicon
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)'],
}
