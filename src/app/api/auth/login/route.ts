import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyPassword, createSession, ensureDefaultAdmin } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// POST /api/auth/login — 登录（第一步：用户名+密码）
export async function POST(req: NextRequest) {
  await ensureDefaultAdmin()
  const { username, password } = await req.json()

  if (!username || !password) {
    return NextResponse.json({ error: '用户名和密码必填' }, { status: 400 })
  }

  const user = await db.user.findUnique({ where: { username } })
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return NextResponse.json({ error: '用户名或密码错误' }, { status: 401 })
  }

  // 如果启用了 OTP，返回需要 OTP 验证
  if (user.otpEnabled && user.otpSecret) {
    return NextResponse.json({
      requireOTP: true,
      userId: user.id,
      message: '请输入二次验证码',
    })
  }

  // 未启用 OTP，直接创建 session
  const token = createSession(user.id, user.username)
  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, username: user.username, role: user.role },
  })
  res.cookies.set('t-agent-session', token, {
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 86400,
    path: '/',
  })
  return res
}
