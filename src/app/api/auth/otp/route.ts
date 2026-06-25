import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyOTP, createSession } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf'

export const dynamic = 'force-dynamic'

// POST /api/auth/otp — OTP 二次验证
export async function POST(req: NextRequest) {
  const { userId, otpToken } = await req.json()

  if (!userId || !otpToken) {
    return NextResponse.json({ error: 'userId 和 otpToken 必填' }, { status: 400 })
  }

  // 速率限制：每用户每分钟 5 次 OTP 验证（防暴力破解）
  const limited = rateLimit(`otp:${userId}`, { max: 5, windowMs: 60_000 })
  if (limited) return limited

  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user || !user.otpEnabled || !user.otpSecret) {
    return NextResponse.json({ error: 'OTP 未启用或用户不存在' }, { status: 400 })
  }

  if (!verifyOTP(otpToken, user.otpSecret)) {
    return NextResponse.json({ error: '验证码错误或已过期' }, { status: 401 })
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
    sameSite: 'lax', // 允许顶层导航携带 cookie，避免 OTP 登录后跳转回 /login
    maxAge: 8 * 3600,
    path: '/',
  })
  setCsrfCookie(res, csrfToken)
  return res
}
