import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { suggestProfileUpdates } from '@/lib/personal-profile'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const result = await suggestProfileUpdates(id)
  return NextResponse.json(result)
}
