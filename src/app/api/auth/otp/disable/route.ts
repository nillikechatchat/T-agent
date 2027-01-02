import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyPassword, revokeUserSessions } from '@/lib/auth'
import { requireSession } from '@/lib/session-guard'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/auth/otp/disable — 禁用 OTP（需密码确认）
// 请求体：{ password }
// 流程：requireSession → verifyPassword(password) → 清除 OTP 相关字段
//       → 吊销该用户所有 session（强制重新登录）
export async function POST(req: NextRequest) {
  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  const limited = await rateLimit(`auth-otp-disable:${sessionCheck.userId}`, { max: 5, windowMs: 60_000 })
  if (limited) return limited

  // 2. 解析请求体
  const parsed = await readJsonBody<{ password?: unknown }>(req)
  if (!parsed.ok) return parsed.response
  const { password } = parsed.body
  if (typeof password !== 'string' || !password || password.length > 512) {
    return NextResponse.json({ error: '密码必填' }, { status: 400 })
  }

  // 3. 取出用户
  const user = await db.user.findUnique({ where: { id: sessionCheck.userId } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  if (!user.otpEnabled) {
    return NextResponse.json({ error: 'OTP 未启用，无需禁用' }, { status: 400 })
  }

  // 4. 密码确认
  const ok = await verifyPassword(password, user.passwordHash)
  if (!ok) {
    return NextResponse.json({ error: '密码错误' }, { status: 401 })
  }

  // 5. 清除 OTP 相关字段
  try {
    await db.user.update({
      where: { id: user.id },
      data: {
        otpSecret: '',
        otpEnabled: false,
        otpEnabledAt: null,
        otpRecoveryCodes: '[]',
      },
    })
  } catch (e) {
    console.error('[otp/disable] 禁用 OTP 失败:', e)
    return NextResponse.json({ error: '禁用 OTP 失败，请稍后再试' }, { status: 500 })
  }

  // 6. 吊销该用户所有 session（包括当前 session），强制重新登录
  await recordAudit({
    action: 'auth.otp.disabled',
    userId: user.id,
    resource: `user:${user.username}`,
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })

  await revokeUserSessions(user.id)

  // 7. 清除当前 cookie
  const res = NextResponse.json({
    ok: true,
    message: 'OTP 已禁用，请重新登录',
  })
  res.cookies.delete('t-agent-session')
  return res
}
