import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { verifyOTP, createSession } from '@/lib/auth'
import { rateLimit } from '@/lib/rate-limit'
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf'
import { setSessionCookie } from '@/lib/cookie-utils'
import { resolveClientIp } from '@/lib/client-ip'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import {
  consumeLoginChallenge,
  recordChallengeFailure,
  verifyLoginChallenge,
} from '@/lib/login-challenge'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/auth/otp — OTP 二次验证
// 请求体：{ userId, otpToken, challengeToken }
// challengeToken 由 /api/auth/login 在密码校验通过后签发，一次性有效。
export async function POST(req: NextRequest) {
  const parsed = await readJsonBody<{
    userId?: unknown
    otpToken?: unknown
    challengeToken?: unknown
  }>(req)
  if (!parsed.ok) return parsed.response
  const { userId, otpToken, challengeToken } = parsed.body

  if (!userId || !otpToken) {
    return NextResponse.json({ error: 'userId 和 otpToken 必填' }, { status: 400 })
  }
  if (typeof userId !== 'string' || typeof otpToken !== 'string') {
    return NextResponse.json({ error: '请求参数格式错误' }, { status: 400 })
  }
  if (userId.length > 128 || otpToken.length > 32) {
    return NextResponse.json({ error: '请求参数格式错误' }, { status: 400 })
  }
  const challenge = typeof challengeToken === 'string' ? challengeToken : undefined
  if (challenge && challenge.length > 256) {
    return NextResponse.json({ error: '请求参数格式错误' }, { status: 400 })
  }
  if (!/^\d{6}$/.test(otpToken.trim())) {
    return NextResponse.json({ error: '验证码必须为 6 位数字' }, { status: 400 })
  }

  // 速率限制：每用户每分钟 5 次 + 每 IP 每分钟 15 次（防暴力破解与分布式撞库）
  const clientIp = resolveClientIp(req)
  const userAgent = req.headers.get('user-agent') || ''
  const limited = (await rateLimit(`otp:${userId}`, { max: 5, windowMs: 60_000 }))
    ?? (await rateLimit(`otp-ip:${clientIp}`, { max: 15, windowMs: 60_000 }))
  if (limited) return limited

  // 必须持有密码校验后签发的挑战令牌，否则视为未通过第一因素
  if (!(await verifyLoginChallenge(challenge, userId))) {
    await recordAudit({
      action: 'auth.otp.failed',
      resource: `user:${userId}`,
      details: { reason: 'invalid_challenge' },
      ipAddress: clientIp,
      userAgent,
    })
    return NextResponse.json(
      { error: '登录会话已过期或无效，请重新输入密码', code: 'CHALLENGE_INVALID' },
      { status: 401 }
    )
  }

  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user || !user.otpEnabled || !user.otpSecret) {
    return NextResponse.json({ error: 'OTP 未启用或用户不存在' }, { status: 400 })
  }

  if (user.status === 'disabled') {
    return NextResponse.json({ error: '账号已被禁用，请联系管理员' }, { status: 403 })
  }

  if (!verifyOTP(otpToken, user.otpSecret)) {
    const remaining = await recordChallengeFailure(challenge)
    if (remaining === 0) {
      return NextResponse.json(
        { error: '验证码错误次数过多，请重新输入密码', code: 'CHALLENGE_EXHAUSTED' },
        { status: 401 }
      )
    }
    await recordAudit({
      action: 'auth.otp.failed',
      userId: user.id,
      resource: `user:${user.username}`,
      ipAddress: clientIp,
      userAgent,
    })
    return NextResponse.json({ error: `验证码错误或已过期（剩余 ${remaining} 次尝试）` }, { status: 401 })
  }

  // 验证成功：消费挑战令牌（一次性）
  await consumeLoginChallenge(challenge, userId)

  await db.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  }).catch((e) => console.error('[otp] 记录最后登录时间失败:', e))

  await recordAudit({
    action: 'auth.login.success',
    userId: user.id,
    resource: `user:${user.username}`,
    details: { username: user.username, via: 'otp' },
    ipAddress: clientIp,
    userAgent,
  })

  const token = await createSession(user.id, user.username, user.role, {
    userAgent,
    ip: clientIp,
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
