import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { deleteOwnAccount } from '@/lib/account-data'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// DELETE /api/account — 用户自助永久删除自己的账号
export async function DELETE(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const result = await deleteOwnAccount(session.userId)
  if (!result.ok) {
    if (result.code === 'LAST_ADMIN') {
      return NextResponse.json(
        { error: '不能删除最后一个管理员账号' },
        { status: 400 }
      )
    }
    return NextResponse.json({ error: '用户不存在' }, { status: 404 })
  }
  await recordAudit({
    action: 'user.delete',
    userId: session.userId,
    resource: `user:${session.username}`,
    details: { selfService: true },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  }).catch(() => {})
  const res = NextResponse.json({ ok: true })
  res.cookies.delete('t-agent-session')
  res.cookies.delete('t-agent-csrf')
  return res
}
