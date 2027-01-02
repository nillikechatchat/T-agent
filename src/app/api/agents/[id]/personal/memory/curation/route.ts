import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import {
  applyMemoryCuration,
  suggestMemoryCuration,
  type MemoryCurationSuggestion,
} from '@/lib/personal-memory-curation'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'
import { readPersonalJsonBody } from '@/lib/personal-json-body'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const result = await suggestMemoryCuration(id)
  return NextResponse.json(result)
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const parsed = await readPersonalJsonBody<{
    suggestion?: Partial<MemoryCurationSuggestion>
  }>(req)
  if (!parsed.ok) return parsed.response
  const body = parsed.body
  const raw = body?.suggestion
  if (!raw || typeof raw !== 'object') {
    return NextResponse.json({ error: 'suggestion 必填' }, { status: 400 })
  }
  const action = raw.action === 'merge' || raw.action === 'trim' || raw.action === 'delete'
    ? raw.action
    : null
  const labels = Array.isArray(raw.labels)
    ? raw.labels.filter((label): label is string => typeof label === 'string' && Boolean(label.trim())).map((label) => label.trim())
    : []
  if (!action || labels.length === 0) {
    return NextResponse.json({ error: 'suggestion 需要 action 与 labels' }, { status: 400 })
  }
  const content = typeof raw.content === 'string' ? raw.content : ''
  if (action !== 'delete' && !content.trim()) {
    return NextResponse.json({ error: 'merge/trim 需要 content' }, { status: 400 })
  }
  const result = await applyMemoryCuration(id, {
    id: typeof raw.id === 'string' ? raw.id : `${action}:${labels.join('|')}`,
    action,
    labels,
    content,
    reason: typeof raw.reason === 'string' ? raw.reason : '',
  }, session.userId)
  return NextResponse.json(result)
}
