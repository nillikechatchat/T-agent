import { NextRequest, NextResponse } from 'next/server'
import { requireSession } from '@/lib/session-guard'
import { createInviteCode, listInviteCodes } from '@/lib/invites'
import { readJsonBody } from '@/lib/json-body'

export const dynamic = 'force-dynamic'

// GET /api/admin/invites — 邀请码列表（仅管理员）
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  if (session.role !== 'admin') {
    return NextResponse.json({ error: '需要管理员权限' }, { status: 403 })
  }
  const invites = await listInviteCodes()
  return NextResponse.json({ invites })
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
  let expiresAt: Date | null = null
  if (expiresInDays !== undefined) {
    if (typeof expiresInDays !== 'number' || !Number.isFinite(expiresInDays) || expiresInDays <= 0) {
      return NextResponse.json({ error: 'expiresInDays 必须是正数' }, { status: 400 })
    }
    expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000)
  }
  const invite = await createInviteCode({
    createdBy: session.userId,
    maxUses,
    expiresAt,
    note,
  })
  return NextResponse.json({ invite }, { status: 201 })
}
