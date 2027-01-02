import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  getInboxPatrolDigest,
  getInboxPatrolHistory,
  runInboxPatrolForAgent,
} from '@/lib/personal-inbox-patrol'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const [digest, history] = await Promise.all([
    getInboxPatrolDigest(id),
    getInboxPatrolHistory(id),
  ])
  return NextResponse.json({ digest, history })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const parsed = await readPersonalJsonBody(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body as Record<string, unknown>
  const maxTriage = typeof body.maxTriage === 'number' && Number.isFinite(body.maxTriage)
    ? Math.min(5, Math.max(1, Math.floor(body.maxTriage)))
    : undefined
  const digest = await runInboxPatrolForAgent(id, { maxTriage })
  return NextResponse.json({ digest })
}
