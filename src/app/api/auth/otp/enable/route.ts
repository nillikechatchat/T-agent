import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import {
  verifyOTP,
  generateRecoveryCodes,
  hashRecoveryCodes,
} from '@/lib/auth'
import { requireSession } from '@/lib/session-guard'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// POST /api/auth/otp/enable — 启用 OTP（步骤 2）
// 请求体：{ secret, token }
// 流程：requireSession → verifyOTP(token, secret) → 写 otpSecret + otpEnabled=true
//       + 生成 8 条恢复码（bcrypt hash 存 otpRecoveryCodes）
// 返回明文恢复码（仅此次返回）
export async function POST(req: NextRequest) {
  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  // 2. 解析请求体
  const parsed = await readJsonBody<{ secret?: unknown; token?: unknown }>(req)
  if (!parsed.ok) return parsed.response
  const { secret, token } = parsed.body
  if (!secret || !token) {
    return NextResponse.json({ error: 'secret 和 token 必填' }, { status: 400 })
  }
  if (typeof secret !== 'string' || typeof token !== 'string') {
    return NextResponse.json({ error: 'secret 和 token 格式错误' }, { status: 400 })
  }
  // 只接受本服务生成的 base32 密钥，避免把任意字符串写入用户 OTP 字段
  const normalizedSecret = secret.trim().toUpperCase().replace(/\s+/g, '')
  if (!/^[A-Z2-7]{32,64}$/.test(normalizedSecret)) {
    return NextResponse.json({ error: 'secret 格式错误，请重新扫码设置' }, { status: 400 })
  }
  if (!/^\d{6}$/.test(token.trim())) {
    return NextResponse.json({ error: '验证码必须为 6 位数字' }, { status: 400 })
  }

  // 3. 取出用户
  const user = await db.user.findUnique({ where: { id: sessionCheck.userId } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  if (user.otpEnabled) {
    return NextResponse.json({ error: 'OTP 已启用，无需重复操作' }, { status: 400 })
  }

  // 4. 验证 token（用户扫码后输入的 6 位数字）
  if (!verifyOTP(token.trim(), normalizedSecret)) {
    return NextResponse.json({ error: '验证码错误或已过期' }, { status: 401 })
  }

  // 5. 生成恢复码 + bcrypt hash
  const recoveryCodes = generateRecoveryCodes(8)
  const hashedCodesJson = await hashRecoveryCodes(recoveryCodes)

  // 6. 写入 DB
  try {
    await db.user.update({
      where: { id: user.id },
      data: {
        otpSecret: normalizedSecret,
        otpEnabled: true,
        otpEnabledAt: new Date(),
        otpRecoveryCodes: hashedCodesJson,
      },
    })
  } catch (e) {
    console.error('[otp/enable] 启用 OTP 失败:', e)
    return NextResponse.json({ error: '启用 OTP 失败，请稍后再试' }, { status: 500 })
  }

  // 7. 返回明文恢复码（仅此次返回，前端需提示用户保存）
  await recordAudit({
    action: 'auth.otp.enabled',
    userId: user.id,
    resource: `user:${user.username}`,
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })

  return NextResponse.json({
    ok: true,
    recoveryCodes,
    message: 'OTP 启用成功，请妥善保存恢复码（仅此次展示）',
    otpEnabledAt: new Date().toISOString(),
  })
}
