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
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { issueLoginChallenge } from '@/lib/login-challenge'
import {
  clearLoginFailures,
  getLoginLockout,
  recordLoginFailure,
} from '@/lib/login-lockout'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  await ensureDefaultAdmin()
  const parsed = await readJsonBody<{ username?: unknown; password?: unknown }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const { username, password } = body

  if (typeof username !== 'string' || typeof password !== 'string' ||
      !username.trim() || !password) {
    return NextResponse.json({ error: '用户名和密码必填' }, { status: 400 })
  }
  if (username.length > 32 || password.length > 512) {
    return NextResponse.json({ error: '用户名或密码无效' }, { status: 400 })
  }
  const trimmedUsername = username.trim()

  // 限流检查：默认不信任 X-Forwarded-For（可被客户端伪造以绕过限流）
  // 部署在可信反向代理之后时，设置 TRUST_PROXY=true 再采信代理头
  const clientIP = resolveClientIp(req)
  const userAgent = req.headers.get('user-agent') || ''
  const rateCheck = await checkRateLimit(clientIP)
  if (!rateCheck.allowed) {
    await recordAudit({
      action: 'auth.login.rate_limited',
      resource: `user:${trimmedUsername}`,
      details: { username: trimmedUsername },
      ipAddress: clientIP,
      userAgent,
    })
    return NextResponse.json({ error: '登录尝试过多，请 15 分钟后再试' }, { status: 429 })
  }

  const lockoutKey = `account:${trimmedUsername.toLowerCase()}`
  const lockout = getLoginLockout(lockoutKey)
  if (lockout.locked) {
    const retryAfterSec = Math.ceil(lockout.retryAfterMs / 1000)
    await recordAudit({
      action: 'auth.login.locked',
      resource: `user:${trimmedUsername}`,
      details: { username: trimmedUsername, failures: lockout.failures },
      ipAddress: clientIP,
      userAgent,
    })
    return NextResponse.json(
      { error: `账号连续登录失败过多，请 ${Math.ceil(retryAfterSec / 60)} 分钟后再试` },
      { status: 429, headers: { 'Retry-After': String(retryAfterSec) } }
    )
  }

  const user = await db.user.findUnique({ where: { username: trimmedUsername } })
  // 用户不存在时也执行一次哈希比对，避免通过响应耗时枚举用户名
  const passwordOk = user
    ? await verifyPassword(password, user.passwordHash)
    : await verifyPassword(password, DUMMY_PASSWORD_HASH)
  if (!user || !passwordOk) {
    await recordLoginAttempt(clientIP, false)
    const failure = recordLoginFailure(lockoutKey)
    if (failure.locked) {
      const retryAfterSec = Math.ceil(failure.retryAfterMs / 1000)
      await recordAudit({
        action: 'auth.login.locked',
        resource: `user:${trimmedUsername}`,
        details: { username: trimmedUsername, failures: failure.failures },
        ipAddress: clientIP,
        userAgent,
      })
      return NextResponse.json(
        { error: `账号连续登录失败过多，请 ${Math.ceil(retryAfterSec / 60)} 分钟后再试` },
        { status: 429, headers: { 'Retry-After': String(retryAfterSec) } }
      )
    }
    await recordAudit({
      action: 'auth.login.failed',
      resource: `user:${trimmedUsername}`,
      details: { username: trimmedUsername, reason: user ? 'bad_password' : 'unknown_user' },
      ipAddress: clientIP,
      userAgent,
    })
    return NextResponse.json({ error: `用户名或密码错误（剩余 ${rateCheck.remaining - 1} 次尝试）` }, { status: 401 })
  }

  // 账号被管理员禁用：拒绝登录（此前 status 字段只存不读，禁用后仍可登录）
  if (user.status === 'disabled') {
    await recordLoginAttempt(clientIP, false)
    await recordAudit({
      action: 'auth.login.failed',
      userId: user.id,
      resource: `user:${user.username}`,
      details: { username: user.username, reason: 'account_disabled' },
      ipAddress: clientIP,
      userAgent,
    })
    return NextResponse.json({ error: '账号已被禁用，请联系管理员' }, { status: 403 })
  }

  await recordLoginAttempt(clientIP, true)
  clearLoginFailures(lockoutKey)
  // 记录最后登录时间（用户管理页「最后登录」列此前永远显示为空）
  await db.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  }).catch((e) => console.error('[login] 记录最后登录时间失败:', e))
  await recordAudit({
    action: 'auth.login.success',
    userId: user.id,
    resource: `user:${user.username}`,
    details: { username: user.username, requireOTP: Boolean(user.otpEnabled && user.otpSecret) },
    ipAddress: clientIP,
    userAgent,
  })

  if (user.otpEnabled && user.otpSecret) {
    // 密码已通过：签发一次性挑战令牌，OTP / 恢复码步骤必须携带，
    // 否则知道 userId 的人可直接撞验证码绕过密码环节。
    return NextResponse.json({
      requireOTP: true,
      userId: user.id,
      challengeToken: await issueLoginChallenge(user.id),
      message: '请输入二次验证码',
    })
  }

  const token = await createSession(user.id, user.username, user.role, {
    userAgent,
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
