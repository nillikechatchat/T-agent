import { NextRequest, NextResponse } from 'next/server'
import { requireAgentAccess, requireAgentWriteAccess } from '@/lib/agent-access'
import { db } from '@/lib/db'
import { pushDailyPlanForAgent } from '@/lib/personal-daily-plan'
import { readMetadata } from '@/lib/personal-inbox'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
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
  const result = await pushDailyPlanForAgent(id, new Date(), true)
  return NextResponse.json(result, { status: result.delivered ? 201 : 200 })
}
