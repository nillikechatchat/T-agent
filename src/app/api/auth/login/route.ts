import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  verifyPassword,
  createSession,
  ensureDefaultAdmin,
  checkRateLimit,
  recordLoginAttempt,
  DUMMY_PASSWORD_HASH,
} from '@/lib/auth'
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf'
import { setSessionCookie } from '@/lib/cookie-utils'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  await ensureDefaultAdmin()
  const { username, password } = await req.json()

  if (!username || !password) {
    return NextResponse.json({ error: '用户名和密码必填' }, { status: 400 })
  }

  // 限流检查：默认不信任 X-Forwarded-For（可被客户端伪造以绕过限流）
  // 部署在可信反向代理之后时，设置 TRUST_PROXY=true 再采信代理头
  const clientIP = resolveClientIp(req)
  const rateCheck = checkRateLimit(clientIP)
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: '登录尝试过多，请 15 分钟后再试' }, { status: 429 })
  }

  const user = await db.user.findUnique({ where: { username } })
  // 用户不存在时也执行一次哈希比对，避免通过响应耗时枚举用户名
  const passwordOk = user
    ? await verifyPassword(password, user.passwordHash)
    : await verifyPassword(password, DUMMY_PASSWORD_HASH)
  if (!user || !passwordOk) {
    recordLoginAttempt(clientIP, false)
    return NextResponse.json({ error: `用户名或密码错误（剩余 ${rateCheck.remaining - 1} 次尝试）` }, { status: 401 })
  }

  recordLoginAttempt(clientIP, true)

  if (user.otpEnabled && user.otpSecret) {
    return NextResponse.json({
      requireOTP: true,
      userId: user.id,
      message: '请输入二次验证码',
    })
  }

  const token = await createSession(user.id, user.username, user.role, {
    userAgent: req.headers.get('user-agent') || '',
    ip: clientIP,
  })
  // 生成并下发 CSRF token
  const csrfToken = generateCsrfToken()
  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, username: user.username, role: user.role },
    csrfToken,
  })
  // 根据请求协议智能判断 secure（修复 HTTP 部署下 cookie 不回传导致的登录循环）
  setSessionCookie(res, token, req)
  setCsrfCookie(res, csrfToken, req)
  return res
}
