import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  verifyRecoveryCode,
  removeRecoveryCodeByIndex,
  createSession,
} from '@/lib/auth'
import { setSessionCookie } from '@/lib/cookie-utils'
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf'
import { resolveClientIp } from '@/lib/client-ip'
import { rateLimit } from '@/lib/rate-limit'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import {
  consumeLoginChallenge,
  recordChallengeFailure,
  verifyLoginChallenge,
} from '@/lib/login-challenge'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/auth/otp/recover — 使用恢复码登录（OTP 验证器丢失场景）
// 请求体：{ userId, recoveryCode, challengeToken }
// 流程：校验挑战令牌 → 取出用户 → 校验 recoveryCode（bcrypt compare）→ 删除该恢复码
//       → 生成新 session → 设 cookie → 返回登录成功
// 不匹配返回 401
export async function POST(req: NextRequest) {
  // 1. 解析请求体
  const parsed = await readJsonBody<{
    userId?: unknown
    recoveryCode?: unknown
    challengeToken?: unknown
  }>(req)
  if (!parsed.ok) return parsed.response
  const { userId, recoveryCode, challengeToken } = parsed.body
  if (!userId || !recoveryCode) {
    return NextResponse.json({ error: 'userId 和 recoveryCode 必填' }, { status: 400 })
  }
  if (typeof userId !== 'string' || typeof recoveryCode !== 'string') {
    return NextResponse.json({ error: '请求参数格式错误' }, { status: 400 })
  }
  if (userId.length > 128 || recoveryCode.length > 128) {
    return NextResponse.json({ error: '请求参数格式错误' }, { status: 400 })
  }
  const challenge = typeof challengeToken === 'string' ? challengeToken : undefined
  if (challenge && challenge.length > 256) {
    return NextResponse.json({ error: '请求参数格式错误' }, { status: 400 })
  }

  // 限流：恢复码是恢复账号的最后一道门，必须防爆破
  const clientIp = resolveClientIp(req)
  const userAgent = req.headers.get('user-agent') || ''
  const limited = (await rateLimit(`otp-recover:${userId}`, { max: 5, windowMs: 60_000 }))
    ?? (await rateLimit(`otp-recover-ip:${clientIp}`, { max: 10, windowMs: 60_000 }))
  if (limited) return limited

  // 恢复码同样必须先通过密码环节：没有有效挑战令牌一律拒绝
  if (!(await verifyLoginChallenge(challenge, userId))) {
    await recordAudit({
      action: 'auth.recovery.used',
      resource: `user:${userId}`,
      details: { success: false, reason: 'invalid_challenge' },
      ipAddress: clientIp,
      userAgent,
    })
    return NextResponse.json(
      { error: '登录会话已过期或无效，请重新输入密码', code: 'CHALLENGE_INVALID' },
      { status: 401 }
    )
  }

  // 2. 取出用户
  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  if (!user.otpEnabled) {
    return NextResponse.json({ error: 'OTP 未启用，无需使用恢复码' }, { status: 400 })
  }
  if (user.status === 'disabled') {
    return NextResponse.json({ error: '账号已被禁用，请联系管理员' }, { status: 403 })
  }

  // 3. 校验恢复码
  const matchedIndex = await verifyRecoveryCode(recoveryCode, user.otpRecoveryCodes)
  if (matchedIndex < 0) {
    const remaining = await recordChallengeFailure(challenge)
    await recordAudit({
      action: 'auth.recovery.used',
      userId: user.id,
      resource: `user:${user.username}`,
      details: { success: false },
      ipAddress: clientIp,
      userAgent,
    })
    if (remaining === 0) {
      return NextResponse.json(
        { error: '恢复码错误次数过多，请重新输入密码', code: 'CHALLENGE_EXHAUSTED' },
        { status: 401 }
      )
    }
    return NextResponse.json({ error: `恢复码无效或已使用（剩余 ${remaining} 次尝试）` }, { status: 401 })
  }

  // 恢复码校验通过：消费挑战令牌（一次性）
  await consumeLoginChallenge(challenge, userId)

  // 4. 删除该恢复码（一次性使用），同时记录最后登录时间
  const newHashedCodes = removeRecoveryCodeByIndex(user.otpRecoveryCodes, matchedIndex)
  try {
    await db.user.update({
      where: { id: user.id },
      data: {
        otpRecoveryCodes: newHashedCodes,
        lastLoginAt: new Date(),
      },
    })
  } catch (e) {
    console.error('[otp/recover] 删除恢复码失败:', e)
    return NextResponse.json({ error: '登录失败，请稍后再试' }, { status: 500 })
  }

  // 5. 生成新 session（恢复码登录不要求 OTP 二次验证）
  await recordAudit({
    action: 'auth.recovery.used',
    userId: user.id,
    resource: `user:${user.username}`,
    details: { success: true },
    ipAddress: clientIp,
    userAgent,
  })

  const token = await createSession(user.id, user.username, user.role, {
    userAgent,
    ip: clientIp,
  })

  // 6. 计算剩余恢复码数量（提示用户）
  let remainingCount = 0
  try {
    remainingCount = JSON.parse(newHashedCodes).length
  } catch {
    remainingCount = 0
  }

  // 7. 设 cookie 并返回
  const csrfToken = generateCsrfToken()
  const res = NextResponse.json({
    ok: true,
    user: { id: user.id, username: user.username, role: user.role },
    csrfToken,
    remainingRecoveryCodes: remainingCount,
    message:
      remainingCount === 0
        ? '已用尽所有恢复码，建议尽快禁用并重新启用 OTP 生成新恢复码'
        : `登录成功，剩余 ${remainingCount} 条恢复码`,
  })
  setSessionCookie(res, token, req)
  setCsrfCookie(res, csrfToken, req)
  return res
}
