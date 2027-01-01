import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { pushDailyPlanForAgent } from '@/lib/personal-daily-plan'
import { readMetadata } from '@/lib/personal-inbox'
import { requireSession } from '@/lib/session-guard'
import { enforceUsageQuota } from '@/lib/quota-response'

export const dynamic = 'force-dynamic'

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

const PREFERENCE_STATUSES = ['positive', 'negative', 'mixed', 'insufficient']

function readPreferenceSignals(value: unknown) {
  if (!Array.isArray(value)) return []
  const signals: Array<Record<string, unknown>> = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    if (
      typeof record.id !== 'string'
      || typeof record.kind !== 'string'
      || typeof record.label !== 'string'
      || typeof record.statement !== 'string'
      || typeof record.status !== 'string'
      || !PREFERENCE_STATUSES.includes(record.status)
      || typeof record.confidence !== 'number'
      || typeof record.sampleSize !== 'number'
    ) continue
    signals.push({
      id: record.id,
      kind: record.kind,
      label: record.label,
      status: record.status,
      confidence: record.confidence,
      sampleSize: record.sampleSize,
      statement: record.statement,
    })
  }
  return signals.slice(0, 5)
}

function readClarification(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (
    typeof record.id !== 'string'
    || typeof record.question !== 'string'
    || typeof record.reason !== 'string'
    || typeof record.confidence !== 'number'
  ) return null
  return {
    id: record.id,
    signalId: typeof record.signalId === 'string' ? record.signalId : record.id,
    question: record.question,
    reason: record.reason,
    confidence: record.confidence,
  }
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentAccess(id, session)) {
    return NextResponse.json({ error: '未找到' }, { status: 404 })
  }
  const dateKey = localDateKey(new Date())
  const item = await db.personalInboxItem.findUnique({
    where: {
      agentId_source_externalId: {
        agentId: id,
        source: 'manual',
        externalId: `daily-plan:${dateKey}`,
      },
    },
    select: { id: true, status: true, metadata: true, priority: true },
  })
  if (!item) return NextResponse.json({ dateKey, plan: null })
  const metadata = readMetadata(item.metadata)
  const rawFeedback = metadata.dailyPlanFeedback && typeof metadata.dailyPlanFeedback === 'object'
    ? metadata.dailyPlanFeedback as Record<string, unknown>
    : null
  return NextResponse.json({
    dateKey,
    plan: {
      id: item.id,
      status: item.status,
      priority: item.priority,
      planConfidence: typeof metadata.planConfidence === 'number' ? metadata.planConfidence : null,
      preferenceSignals: readPreferenceSignals(metadata.preferenceSignals),
      clarification: readClarification(metadata.clarification),
      feedback: rawFeedback
        ? {
            action: typeof rawFeedback.action === 'string' ? rawFeedback.action : '',
            note: typeof rawFeedback.note === 'string' ? rawFeedback.note : '',
          }
        : null,
    },
  })
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const quotaGate = await enforceUsageQuota(session)
  if (!quotaGate.ok) return quotaGate.response
  const result = await pushDailyPlanForAgent(id, new Date(), true)
  return NextResponse.json(result, { status: result.delivered ? 201 : 200 })
}
