import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { createApiToken, listApiTokens } from '@/lib/api-tokens'
import { readJsonBody } from '@/lib/json-body'
import { rateLimit } from '@/lib/rate-limit'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'

export const dynamic = 'force-dynamic'

// GET /api/account/api-tokens — 当前用户的 API Token 列表（不含明文）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const tokens = await listApiTokens(session.userId).catch(() => [])
  return NextResponse.json({ tokens })
}

// POST /api/account/api-tokens — 创建 API Token（明文仅返回一次）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const limited = await rateLimit(`api-token:create:${session.userId}`, { max: 10, windowMs: 60_000 })
  if (limited) return limited

  const parsed = await readJsonBody<{
    name?: string
    scopes?: unknown
    expiresInDays?: number | null
  }>(req)
  if (!parsed.ok) return parsed.response

  const result = await createApiToken(session.userId, parsed.body)
  if (!result.ok) {
    return NextResponse.json({ error: result.reason }, { status: 400 })
  }
  await recordAudit({
    action: 'account.api_token_created',
    userId: session.userId,
    resource: `api-token:${result.tokenView.id}`,
    details: {
      name: result.tokenView.name,
      scopes: result.tokenView.scopes,
      expiresAt: result.tokenView.expiresAt,
    },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  }).catch(() => {})
  return NextResponse.json({ ok: true, token: result.token, tokenView: result.tokenView })
}
