import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyOTP, createSession } from '@/lib/auth'

export const dynamic = 'force-dynamic'

// POST /api/auth/otp — OTP 二次验证
export async function POST(req: NextRequest) {
  const { userId, otpToken } = await req.json()

  if (!userId || !otpToken) {
    return NextResponse.json({ error: 'userId 和 otpToken 必填' }, { status: 400 })
  }

  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user || !user.otpEnabled || !user.otpSecret) {
    return NextResponse.json({ error: 'OTP 未启用或用户不存在' }, { status: 400 })
  }

  if (!verifyOTP(otpToken, user.otpSecret)) {
    return NextResponse.json({ error: '验证码错误或已过期' }, { status: 401 })
  }

  const token = await createSession(user.id, user.username, user.role)
  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, username: user.username, role: user.role },
  })
  res.cookies.set('t-agent-session', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict',
    maxAge: 8 * 3600,
    path: '/',
  })
  return res
}
