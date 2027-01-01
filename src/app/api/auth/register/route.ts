import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { createSession, hashPassword } from '@/lib/auth'
import { generateCsrfToken, setCsrfCookie } from '@/lib/csrf'
import { setSessionCookie } from '@/lib/cookie-utils'
import { resolveClientIp } from '@/lib/client-ip'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { consumeInviteCode } from '@/lib/invites'
import { validatePasswordStrength } from '@/lib/password-policy'
import { rateLimit } from '@/lib/rate-limit'
import { readJsonBody } from '@/lib/json-body'
import { getDefaultBillingPlan, setUserPlan } from '@/lib/billing'
import { getStarterPreviewPlan } from '@/lib/public-pricing'

export const dynamic = 'force-dynamic'

function isSelfRegistrationEnabled(): boolean {
  return process.env.ALLOW_SELF_REGISTRATION === 'true'
}

// GET /api/auth/register — 是否开放自助注册
export async function GET() {
  return NextResponse.json({
    enabled: isSelfRegistrationEnabled(),
    requiresInvite: process.env.REGISTRATION_REQUIRE_INVITE !== 'false',
  })
}

// POST /api/auth/register — 自助注册（默认需邀请码；开启 ALLOW_SELF_REGISTRATION 才可用）
export async function POST(req: NextRequest) {
  if (!isSelfRegistrationEnabled()) {
    return NextResponse.json({ error: '当前未开放自助注册，请联系管理员' }, { status: 403 })
  }

  const clientIP = resolveClientIp(req)
  const limited = await rateLimit(`register:${clientIP}`, { max: 5, windowMs: 15 * 60_000 })
  if (limited) return limited

  const parsed = await readJsonBody<{
    username?: string
    password?: string
    email?: string
    inviteCode?: string
  }>(req)
  if (!parsed.ok) return parsed.response
  const { username, password, email, inviteCode } = parsed.body

  if (!username || typeof username !== 'string' || !username.trim()) {
    return NextResponse.json({ error: '用户名必填' }, { status: 400 })
  }
  if (!password || typeof password !== 'string') {
    return NextResponse.json({ error: '密码必填' }, { status: 400 })
  }
  const trimmedUsername = username.trim()
  if (trimmedUsername.length < 2 || trimmedUsername.length > 32) {
    return NextResponse.json({ error: '用户名长度需在 2-32 之间' }, { status: 400 })
  }
  const strengthError = validatePasswordStrength(password, trimmedUsername)
  if (strengthError) return NextResponse.json({ error: strengthError }, { status: 400 })

  const finalEmail = (email || '').trim()
  if (finalEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalEmail)) {
    return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 })
  }

  const existing = await db.user.findUnique({ where: { username: trimmedUsername } })
  if (existing) return NextResponse.json({ error: '用户名已存在' }, { status: 409 })

  const requiresInvite = process.env.REGISTRATION_REQUIRE_INVITE !== 'false'
  if (requiresInvite) {
    if (!inviteCode || typeof inviteCode !== 'string') {
      return NextResponse.json({ error: '需要邀请码才能注册' }, { status: 400 })
    }
    const consumed = await consumeInviteCode(inviteCode)
    if (!consumed.ok) {
      return NextResponse.json({ error: consumed.reason }, { status: 400 })
    }
  }

  try {
    const passwordHash = await hashPassword(password)
    const user = await db.user.create({
      data: {
        username: trimmedUsername,
        passwordHash,
        email: finalEmail,
        role: 'user',
        status: 'active',
      },
      select: { id: true, username: true, role: true },
    })

    const defaultPlan = getDefaultBillingPlan() ?? getStarterPreviewPlan()
    try {
      await setUserPlan(user.id, defaultPlan.id)
    } catch (e) {
      console.warn('[register] 初始化默认套餐失败:', e)
    }

    const token = await createSession(user.id, user.username, user.role, {
      userAgent: req.headers.get('user-agent') || '',
      ip: clientIP,
    })
    const csrfToken = generateCsrfToken()
    const res = NextResponse.json({
      ok: true,
      user: { id: user.id, username: user.username, role: user.role },
      csrfToken,
    })
    setSessionCookie(res, token, req)
    setCsrfCookie(res, csrfToken, req)

    await recordAudit({
      action: 'user.create',
      userId: user.id,
      resource: `user:${user.username}`,
      details: { username: user.username, role: user.role, source: 'self-register' },
      ipAddress: clientIP,
      userAgent: req.headers.get('user-agent') || '',
    })
    return res
  } catch (e) {
    console.error('[register] 注册失败:', e)
    return NextResponse.json({ error: '注册失败，请稍后重试' }, { status: 500 })
  }
}
