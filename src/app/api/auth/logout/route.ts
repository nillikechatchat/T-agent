import { NextRequest, NextResponse } from 'next/server'
import { destroySession } from '@/lib/auth'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// POST /api/auth/logout — 登出
export async function POST(req: NextRequest) {
  const cookie = req.headers.get('cookie') || ''
  const match = cookie.match(/t-agent-session=([^;]+)/)
  if (match) {
    await destroySession(match[1])
  }
  // 审计：登出发生在销毁 session 之后，此处无法再反查用户，仅记录来源
  await recordAudit({
    action: 'auth.logout',
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  const res = NextResponse.json({ ok: true })
  res.cookies.delete('t-agent-session')
  return res
}
