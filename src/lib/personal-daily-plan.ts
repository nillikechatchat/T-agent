import { db } from '@/lib/db'
import { buildPersonalBrief } from '@/lib/personal-agent'
import { buildPersonalSchedule } from '@/lib/personal-schedule'
import { isQuietHours, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'
import {
  clockToMinutes,
  normalizeDailyPlanConfig,
  resolveAgentDailyPlanConfig,
} from '@/lib/personal-daily-plan-prefs'

export interface DailyPlanDeliveryResult {
  delivered: boolean
  reason?: 'disabled' | 'outside_window' | 'quiet_hours'
  itemId?: string
  reused?: boolean
}

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function endOfLocalDay(date: Date): Date {
  const result = new Date(date)
  result.setHours(23, 59, 0, 0)
  return result
}

export async function pushDailyPlanForAgent(
  agentId: string,
  now = new Date(),
  force = false
): Promise<DailyPlanDeliveryResult> {
  const config = await resolveAgentDailyPlanConfig(agentId)
    .catch(() => normalizeDailyPlanConfig(null))
  if (!force) {
    if (!config.enabled) {
      return { delivered: false, reason: 'disabled' }
    }
    const minuteOfDay = now.getHours() * 60 + now.getMinutes()
    if (minuteOfDay < clockToMinutes(config.start) || minuteOfDay >= clockToMinutes(config.end)) {
      return { delivered: false, reason: 'outside_window' }
    }
    const quietHours = await resolveAgentQuietHours(agentId).catch(() => null)
    if (quietHours && isQuietHours(now, quietHours)) {
      return { delivered: false, reason: 'quiet_hours' }
    }
  }
  const dateKey = localDateKey(now)
  const externalId = `daily-plan:${dateKey}`
  const where = {
    agentId_source_externalId: {
      agentId,
      source: 'manual',
      externalId,
    },
  }
  if (!force) {
    const existing = await db.personalInboxItem.findUnique({
      where,
      select: { id: true },
    }).catch(() => null)
    if (existing) {
      return { delivered: true, itemId: existing.id, reused: true }
    }
  }
  const [brief, schedule] = await Promise.all([
    buildPersonalBrief(agentId, { now, windowHours: 24 }),
    buildPersonalSchedule(agentId, { now, days: 1, focusMinutes: config.focusMinutes }),
  ])
  const focusBlocks = schedule.blocks.filter((block) => block.kind === 'focus')
  const urgentSignals = brief.counts.pendingApprovals
    + brief.counts.overdueTasks
    + brief.counts.urgentInbox
  const priority = urgentSignals > 0
    ? 'high'
    : brief.counts.activeGoals > 0 || focusBlocks.length > 0
      ? 'medium'
      : 'low'
  const summary = [
    brief.nextActions[0] || '查看今日简报并安排重点',
    focusBlocks[0]
      ? `建议专注：${focusBlocks[0].title}（${focusBlocks[0].minutes} 分钟）`
      : '今日暂无建议专注块',
    `关注 ${brief.attention.length} 项`,
  ].join('；').slice(0, 2000)
  const contentBrief = config.density === 'concise'
    ? {
        ...brief,
        nextActions: brief.nextActions.slice(0, 2),
        attention: brief.attention.slice(0, 3),
      }
    : brief
  const contentSchedule = config.density === 'concise'
    ? { ...schedule, blocks: schedule.blocks.slice(0, 6) }
    : schedule
  const content = JSON.stringify({
    dateKey,
    generatedAt: now.toISOString(),
    density: config.density,
    brief: contentBrief,
    schedule: contentSchedule,
  }).slice(0, 50000)
  const metadata = JSON.stringify({
    type: 'daily_plan',
    dateKey,
    windowHours: 24,
    windowStart: config.start,
    windowEnd: config.end,
    density: config.density,
    focusBlockCount: focusBlocks.length,
    briefAttentionCount: brief.attention.length,
  })
  const item = await db.personalInboxItem.upsert({
    where,
    create: {
      agentId,
      source: 'manual',
      externalId,
      kind: 'task',
      title: `今日计划 · ${dateKey}`,
      summary,
      content,
      status: 'unread',
      priority,
      dueAt: endOfLocalDay(now),
      metadata,
    },
    update: {
      title: `今日计划 · ${dateKey}`,
      summary,
      content,
      priority,
      dueAt: endOfLocalDay(now),
      metadata,
    },
  })
  return { delivered: true, itemId: item.id }
}

/**
 * 每天 07:30–11:00 为活跃 Personal Agent 投递一条今日计划。
 * externalId 按日期幂等，调度器重入或服务重启不会产生重复事件。
 */
export async function pushDailyPlans(now = new Date()): Promise<number> {
  const agents = await db.agent.findMany({
    where: { type: 'personal', status: 'active' },
    select: { id: true },
    take: 200,
  })
  let delivered = 0
  for (const agent of agents) {
    try {
      const result = await pushDailyPlanForAgent(agent.id, now, false)
      if (result.delivered && !result.reused) delivered += 1
    } catch {
      // 单个智能体失败不影响其他智能体
    }
  }
  return delivered
}
