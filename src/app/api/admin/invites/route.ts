import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import {
  createInviteCode,
  listInviteCodes,
  setInviteCodeDisabled,
} from '@/lib/invites'
import { readJsonBody } from '@/lib/json-body'
import { recordAudit } from '@/lib/protocol-stack/audit-log'
import { resolveClientIp } from '@/lib/client-ip'
import { isValidRedeemCode, normalizeRedeemCode } from '@/lib/billing-code-input'

export const dynamic = 'force-dynamic'

// GET /api/admin/invites — 邀请码列表（仅管理员）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const invites = await listInviteCodes()
  const now = Date.now()
  const summary = {
    total: invites.length,
    active: invites.filter((invite) =>
      !invite.disabled &&
      invite.usedCount < invite.maxUses &&
      (!invite.expiresAt || new Date(invite.expiresAt).getTime() > now)
    ).length,
    used: invites.reduce((sum, invite) => sum + invite.usedCount, 0),
    disabled: invites.filter((invite) => invite.disabled).length,
  }
  return NextResponse.json({ invites, summary })
}

// POST /api/admin/invites — 创建邀请码（仅管理员）
export async function POST(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const parsed = await readJsonBody<{ maxUses?: number; expiresInDays?: number; note?: string }>(req)
  if (!parsed.ok) return parsed.response
  const { maxUses, expiresInDays, note } = parsed.body
  if (maxUses !== undefined && (typeof maxUses !== 'number' || !Number.isInteger(maxUses) || maxUses < 1 || maxUses > 1000)) {
    return NextResponse.json({ error: 'maxUses 必须是 1-1000 的整数' }, { status: 400 })
  }
  let expiresAt: Date | null = null
  if (expiresInDays !== undefined) {
    if (typeof expiresInDays !== 'number' || !Number.isFinite(expiresInDays) || expiresInDays <= 0 || expiresInDays > 3650) {
      return NextResponse.json({ error: 'expiresInDays 必须是 1-3650 之间的正数' }, { status: 400 })
    }
    expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000)
  }
  if (note !== undefined && (typeof note !== 'string' || note.length > 200)) {
    return NextResponse.json({ error: '备注长度不能超过 200 字' }, { status: 400 })
  }
  const invite = await createInviteCode({
    createdBy: session.userId,
    maxUses,
    expiresAt,
    note,
  })
  return NextResponse.json({ invite }, { status: 201 })
}

// PATCH /api/admin/invites — 停用 / 恢复邀请码
export async function PATCH(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const parsed = await readJsonBody<{ code?: string; disabled?: boolean }>(req)
  if (!parsed.ok) return parsed.response
  const { code, disabled } = parsed.body
  if (!isValidRedeemCode(code) || typeof disabled !== 'boolean') {
    return NextResponse.json({ error: 'code 与 disabled 必填' }, { status: 400 })
  }
  const invite = await setInviteCodeDisabled(normalizeRedeemCode(code), disabled)
  if (!invite) return NextResponse.json({ error: '邀请码不存在' }, { status: 404 })
  await recordAudit({
    action: 'billing.invite_updated',
    userId: session.userId,
    resource: `invite:${invite.code}`,
    details: { disabled, usedCount: invite.usedCount, maxUses: invite.maxUses },
    ipAddress: resolveClientIp(req),
    userAgent: req.headers.get('user-agent') || '',
  })
  return NextResponse.json({ ok: true, invite })
}
