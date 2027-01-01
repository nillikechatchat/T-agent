import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { INVITE_KEY_PREFIX, invitePrefKey, isInviteUsable, parseInviteValue } from '@/lib/invites'
import { getRegistrationPolicy } from '@/lib/registration-policy'
import { rateLimit } from '@/lib/rate-limit'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// GET /api/auth/invite?code=XXXX — 公开只读校验邀请码是否可用（不暴露创建者/备注等内部信息）
export async function GET(req: NextRequest) {
  const policy = getRegistrationPolicy()
  if (!policy.enabled || !policy.requiresInvite) {
    return NextResponse.json({ valid: false, reason: '当前无需邀请码' })
  }
  const limited = await rateLimit(`invite-check:${resolveClientIp(req)}`, { max: 120, windowMs: 60_000 })
  if (limited) return limited

  const code = (req.nextUrl.searchParams.get('code') || '').trim().toUpperCase()
  if (!/^[A-Z0-9]{4,16}$/.test(code)) {
    return NextResponse.json({ valid: false, reason: '邀请码格式不正确' })
  }
  const row = await db.setting.findUnique({ where: { key: invitePrefKey(code) } })
  if (!row || !row.key.startsWith(INVITE_KEY_PREFIX)) {
    return NextResponse.json({ valid: false, reason: '邀请码不存在' })
  }
  const record = parseInviteValue(code, row.value)
  if (!record) return NextResponse.json({ valid: false, reason: '邀请码数据无效' })
  const usable = isInviteUsable(record)
  if (!usable.ok) return NextResponse.json({ valid: false, reason: usable.reason || '邀请码不可用' })
  return NextResponse.json({ valid: true, code: record.code })
}
