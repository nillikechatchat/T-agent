import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  hashPassword,
  verifyPassword,
  revokeOtherSessions,
} from '@/lib/auth'
import { requireSession } from '@/lib/session-guard'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { validatePasswordStrength } from '@/lib/password-policy'
import { rateLimit } from '@/lib/rate-limit'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/auth/change-password — 修改密码
// 请求体：{ currentPassword, newPassword }
// 流程：requireSession → verifyPassword(current) → 强度校验 → hashPassword(new)
//       → 更新 passwordHash + lastPasswordChangeAt → 吊销其他 session
export async function POST(req: NextRequest) {
  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  const limited = await rateLimit(`auth-change-password:${sessionCheck.userId}`, { max: 5, windowMs: 60_000 })
  if (limited) return limited

  // 2. 解析请求体
  const parsed = await readJsonBody<{ currentPassword?: unknown; newPassword?: unknown }>(req)
  if (!parsed.ok) return parsed.response
  const { currentPassword, newPassword } = parsed.body
  if (
    typeof currentPassword !== 'string' ||
    typeof newPassword !== 'string' ||
    !currentPassword ||
    !newPassword ||
    currentPassword.length > 512 ||
    newPassword.length > 512
  ) {
    return NextResponse.json({ error: '当前密码和新密码必填' }, { status: 400 })
  }

  // 3. 取出用户
  const user = await db.user.findUnique({ where: { id: sessionCheck.userId } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }

  // 4. 验证当前密码
  const ok = await verifyPassword(currentPassword, user.passwordHash)
  if (!ok) {
    return NextResponse.json({ error: '当前密码错误' }, { status: 401 })
  }

  // 5. 校验新密码强度
  const strengthError = validatePasswordStrength(newPassword, user.username)
  if (strengthError) {
    return NextResponse.json({ error: strengthError.replace(/^密码/, '新密码') }, { status: 400 })
  }

  // 6. 新密码不能与旧密码相同
  if (currentPassword === newPassword) {
    return NextResponse.json({ error: '新密码不能与当前密码相同' }, { status: 400 })
  }

  // 7. 更新密码
  try {
    const newHash = await hashPassword(newPassword)
    await db.user.update({
      where: { id: user.id },
      data: {
        passwordHash: newHash,
        lastPasswordChangeAt: new Date(),
      },
    })
  } catch (e) {
    console.error('[change-password] 更新密码失败:', e)
    return NextResponse.json({ error: '更新密码失败，请稍后再试' }, { status: 500 })
  }

  // 8. 吊销其他 session（保留当前会话）
  const currentToken = req.cookies.get('t-agent-session')?.value
  if (currentToken) {
    await revokeOtherSessions(currentToken)
  }

  await recordAudit({
    action: 'auth.password.changed',
    userId: user.id,
    resource: `user:${user.username}`,
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })

  return NextResponse.json({
    ok: true,
    message: '密码修改成功，其他设备已被强制登出',
  })
}
