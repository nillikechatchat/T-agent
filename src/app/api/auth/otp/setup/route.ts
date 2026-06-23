import { NextRequest, NextResponse } from 'next/server'
import QRCode from 'qrcode'
import { generateOTPSecret, getOTPURI } from '@/lib/auth'
import { requireSession } from '@/lib/session-guard'
import { db } from '@/lib/db'

export const dynamic = 'force-dynamic'

// POST /api/auth/otp/setup — 生成 OTP secret + QR 码 SVG
// 步骤 1：返回 { secret, uri, qrSvg } 给前端展示
// 步骤 2：用户扫码绑定后，调用 /api/auth/otp/enable 验证 token 并启用
export async function POST(req: NextRequest) {
  // 1. 验证登录
  const sessionCheck = await requireSession(req)
  if (!sessionCheck.ok) return sessionCheck.response

  // 2. 已启用则不允许重新 setup（需先 disable）
  const user = await db.user.findUnique({ where: { id: sessionCheck.userId } })
  if (!user) {
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  if (user.otpEnabled) {
    return NextResponse.json({ error: 'OTP 已启用，请先禁用后再重新设置' }, { status: 400 })
  }

  // 3. 生成 secret（每次 setup 都生成新 secret，未启用前不写 DB）
  const secret = generateOTPSecret()
  const uri = getOTPURI(secret, user.username)

  // 4. 生成 QR 码 SVG
  let qrSvg = ''
  try {
    qrSvg = await QRCode.toString(uri, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 240,
      color: { dark: '#0f172a', light: '#ffffff' },
    })
  } catch (e) {
    console.error('[otp/setup] 生成 QR 码失败:', e)
    return NextResponse.json({ error: '生成二维码失败' }, { status: 500 })
  }

  return NextResponse.json({
    ok: true,
    secret,
    uri,
    qrSvg,
    // 提示用户：secret 用于手动输入，uri 用于扫码
    username: user.username,
  })
}
