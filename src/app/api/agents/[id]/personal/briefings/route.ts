import { NextRequest, NextResponse } from 'next/server'
import { requireAgentWriteAccess } from '@/lib/agent-access'
import { buildPersonalBrief } from '@/lib/personal-agent'
import { upsertInboxItem } from '@/lib/personal-inbox'
import { dispatchPersonalPush } from '@/lib/personal-push'
import { requireSession } from '@/lib/session-guard'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const { id } = await params
  if (!await requireAgentWriteAccess(id, session)) {
    return NextResponse.json({ error: '无权操作该智能体' }, { status: 403 })
  }
  const rawHours = Number(req.nextUrl.searchParams.get('windowHours') || 24)
  const windowHours = Number.isFinite(rawHours) ? Math.min(72, Math.max(1, Math.floor(rawHours))) : 24
  const now = new Date()
  const brief = await buildPersonalBrief(id, { now, windowHours })
  const dateKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const externalId = `briefing:${dateKey}`
  const priority = brief.counts.overdueTasks > 0 || brief.counts.pendingApprovals > 0
    ? 'high'
    : brief.counts.inboxItems > 0 || brief.counts.activeGoals > 0
      ? 'medium'
      : 'low'
  const summary = brief.nextActions.slice(0, 3).join('；').slice(0, 1000)
  const item = await upsertInboxItem({
    agentId: id,
    source: 'manual',
    externalId,
    kind: 'task',
    title: `今日简报 · ${dateKey}`,
    summary,
    content: JSON.stringify({
      type: 'personal_briefing',
      dateKey,
      generatedAt: brief.generatedAt,
      windowHours: brief.windowHours,
      counts: brief.counts,
      attention: brief.attention,
      nextActions: brief.nextActions,
    }),
    priority,
    dueAt: new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59),
    metadata: {
      type: 'personal_briefing',
      dateKey,
      windowHours,
      counts: brief.counts,
      nextActions: brief.nextActions,
    },
  })
  void dispatchPersonalPush(id, 'briefing', dateKey, {
    dateKey,
    itemId: item.id,
    title: `今日简报 · ${dateKey}`,
    summary,
    priority,
    counts: brief.counts,
    nextActions: brief.nextActions.slice(0, 5),
  }, now).catch(() => {})
  return NextResponse.json({ item }, { status: 201 })
}
