import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { revokeWebhookSecret } from '@/lib/personal-webhooks'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string; secretId: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id, secretId } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const revoked = await revokeWebhookSecret(id, secretId)
  if (!revoked) return NextResponse.json({ error: '未找到' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
