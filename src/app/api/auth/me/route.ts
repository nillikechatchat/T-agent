import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

// GET /api/auth/me — 获取当前登录用户信息
// 返回：{ user: { id, username, role, otpEnabled, otpEnabledAt, lastPasswordChangeAt, matrixUserId, matrixHomeserver } }
export async function GET(req: NextRequest) {
  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  // 2. 取出用户
  const user = await db.user.findUnique({ where: { id: sessionCheck.userId } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }

  // 3. 返回脱敏后的用户信息（不返回密码 hash / OTP secret / 恢复码 / matrix token）
  return NextResponse.json({
    ok: true,
    user: {
      id: user.id,
      username: user.username,
      role: user.role,
      otpEnabled: user.otpEnabled,
      otpEnabledAt: user.otpEnabledAt,
      lastPasswordChangeAt: user.lastPasswordChangeAt,
      matrixUserId: user.matrixUserId,
      matrixHomeserver: user.matrixHomeserver,
      createdAt: user.createdAt,
    },
  })
}
