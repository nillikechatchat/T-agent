import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { revokeApiToken } from '@/lib/api-tokens'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// DELETE /api/account/api-tokens/[id] — 吊销自己的 API Token
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  const revoked = await revokeApiToken(session.userId, id)
  if (!revoked) {
    return NextResponse.json({ error: 'API Token 不存在' }, { status: 404 })
  }
  await recordAudit({
    action: 'account.api_token_revoked',
    userId: session.userId,
    resource: `api-token:${id}`,
    details: {},
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  }).catch(() => {})
  return NextResponse.json({ ok: true })
}
