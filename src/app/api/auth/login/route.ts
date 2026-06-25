import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyPassword, createSession, ensureDefaultAdmin, checkRateLimit, recordLoginAttempt } from '@/lib/auth'
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  await ensureDefaultAdmin()
  const { username, password } = await req.json()

  if (!username || !password) {
    return NextResponse.json({ error: '用户名和密码必填' }, { status: 400 })
  }

  // 限流检查（使用运行时 IP，不信任 X-Forwarded-For）
  const clientIP = req.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown'
  const rateCheck = checkRateLimit(clientIP)
  if (!rateCheck.allowed) {
    return NextResponse.json({ error: '登录尝试过多，请 15 分钟后再试' }, { status: 429 })
  }

  const user = await db.user.findUnique({ where: { username } })
  if (!user || !await verifyPassword(password, user.passwordHash)) {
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

  const token = await createSession(user.id, user.username, user.role)
  // 生成并下发 CSRF token
  const csrfToken = generateCsrfToken()
  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, username: user.username, role: user.role },
    csrfToken,
  })
  res.cookies.set('t-agent-session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax', // 允许顶层导航携带 cookie，避免登录后跳转回 /login
    maxAge: 8 * 3600,
    path: '/',
  })
  setCsrfCookie(res, csrfToken)
  return res
}
