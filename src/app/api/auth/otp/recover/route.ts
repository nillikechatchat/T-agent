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

export const dynamic = 'force-dynamic'

// POST /api/auth/otp/recover — 使用恢复码登录（OTP 验证器丢失场景）
// 请求体：{ userId, recoveryCode }
// 流程：取出用户 → 校验 recoveryCode（bcrypt compare）→ 删除该恢复码
//       → 生成新 session → 设 cookie → 返回登录成功
// 不匹配返回 401
export async function POST(req: NextRequest) {
  // 1. 解析请求体
  let body: { userId?: string; recoveryCode?: string }
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: '请求体格式错误' }, { status: 400 })
  }
  const { userId, recoveryCode } = body
  if (!userId || !recoveryCode) {
    return NextResponse.json({ error: 'userId 和 recoveryCode 必填' }, { status: 400 })
  }

  // 限流：恢复码是恢复账号的最后一道门，必须防爆破
  const clientIp = resolveClientIp(req)
  const userAgent = req.headers.get('user-agent') || ''
  const limited = rateLimit(`otp-recover:${userId}`, { max: 5, windowMs: 60_000 })
    ?? rateLimit(`otp-recover-ip:${clientIp}`, { max: 10, windowMs: 60_000 })
  if (limited) return limited

  // 2. 取出用户
  const user = await db.user.findUnique({ where: { id: userId } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  if (!user.otpEnabled) {
    return NextResponse.json({ error: 'OTP 未启用，无需使用恢复码' }, { status: 400 })
  }

  // 3. 校验恢复码
  const matchedIndex = await verifyRecoveryCode(recoveryCode, user.otpRecoveryCodes)
  if (matchedIndex < 0) {
    await recordAudit({
      action: 'auth.recovery.used',
      userId: user.id,
      resource: `user:${user.username}`,
      details: { success: false },
      ipAddress: clientIp,
      userAgent,
    })
    return NextResponse.json({ error: '恢复码无效或已使用' }, { status: 401 })
  }

  // 4. 删除该恢复码（一次性使用）
  const newHashedCodes = removeRecoveryCodeByIndex(user.otpRecoveryCodes, matchedIndex)
  try {
    await db.user.update({
      where: { id: user.id },
      data: { otpRecoveryCodes: newHashedCodes },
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
