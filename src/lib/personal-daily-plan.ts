import { db } from '@/lib/db'
import { buildPersonalBrief } from '@/lib/personal-agent'
import { buildPersonalSchedule } from '@/lib/personal-schedule'
import { dispatchPersonalPush } from '@/lib/personal-push'
import { isQuietHours, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'
import { buildPersonalPreferenceMemory } from '@/lib/personal-preference-memory'
import {
  adaptDailyPlanConfig,
  clockToMinutes,
  normalizeDailyPlanConfig,
  resolveAgentDailyPlanConfig,
  type DailyPlanFeedbackSignal,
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

async function loadRecentPlanFeedback(agentId: string): Promise<DailyPlanFeedbackSignal[]> {
  const rows = await db.personalInboxItem.findMany({
    where: {
      agentId,
      source: 'manual',
      externalId: { startsWith: 'daily-plan:' },
      status: { in: ['done', 'archived'] },
    },
    orderBy: { updatedAt: 'desc' },
    take: 12,
    select: { metadata: true },
  }).catch(() => [] as Array<{ metadata: string }>)
  const seenDateKeys = new Set<string>()
  const actions: DailyPlanFeedbackSignal[] = []
  for (const row of rows) {
    try {
      const meta = JSON.parse(row.metadata || '{}') as Record<string, unknown>
      const dateKey = typeof meta.dateKey === 'string' ? meta.dateKey : ''
      const feedback = meta.dailyPlanFeedback && typeof meta.dailyPlanFeedback === 'object'
        ? meta.dailyPlanFeedback as Record<string, unknown>
        : null
      const action = feedback?.action === 'done' || feedback?.action === 'skip' ? feedback.action : null
      if (!dateKey || !action || seenDateKeys.has(dateKey)) continue
      seenDateKeys.add(dateKey)
      actions.push(action)
    } catch {
      continue
    }
  }
  return actions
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
  const recentActions = await loadRecentPlanFeedback(agentId)
  const adaptation = adaptDailyPlanConfig(config, recentActions)
  const effectiveDensity = adaptation.density
  const effectiveFocusMinutes = adaptation.focusMinutes
  const [brief, schedule, preferenceMemory] = await Promise.all([
    buildPersonalBrief(agentId, { now, windowHours: 24 }),
    buildPersonalSchedule(agentId, { now, days: 1, focusMinutes: effectiveFocusMinutes }),
    buildPersonalPreferenceMemory(agentId, { now, windowDays: 30 }).catch(() => null),
  ])
  const planPreferenceSignals = (preferenceMemory?.signals ?? [])
    .filter((signal) => (
      signal.kind === 'plan_density'
      || signal.kind === 'plan_focus'
      || signal.kind === 'schedule_acceptance'
    ))
    .filter((signal) => signal.status !== 'insufficient')
    .slice(0, 3)
  const planConfidence = planPreferenceSignals.length > 0
    ? Math.round(
        planPreferenceSignals.reduce((total, signal) => total + signal.confidence, 0)
        / planPreferenceSignals.length
      )
    : null
  const preferenceSignals = planPreferenceSignals.map((signal) => ({
    id: signal.id,
    kind: signal.kind,
    label: signal.label,
    status: signal.status,
    confidence: signal.confidence,
    sampleSize: signal.sampleSize,
    statement: signal.statement,
  }))
  const planSignalIds = new Set(planPreferenceSignals.map((signal) => signal.id))
  const clarifications = (preferenceMemory?.clarifications ?? [])
    .filter((entry) => planSignalIds.has(entry.signalId))
    .slice(0, 2)
  const clarification = clarifications[0] ?? null
  const shadowDensitySignal = (preferenceMemory?.signals ?? []).find((signal) => (
    signal.kind === 'plan_density'
    && signal.status === 'positive'
    && Boolean(signal.suggestion?.density)
  ))
  const shadowFocusSignal = (preferenceMemory?.signals ?? []).find((signal) => (
    signal.kind === 'plan_focus'
    && signal.status === 'positive'
    && typeof signal.suggestion?.focusMinutes === 'number'
  ))
  const shadowDensity = shadowDensitySignal?.suggestion?.density ?? null
  const shadowFocusMinutes = shadowFocusSignal?.suggestion?.focusMinutes ?? null
  const preferenceShadow = shadowDensity !== null || shadowFocusMinutes !== null
    ? {
        policyDensity: shadowDensity,
        policyFocusMinutes: shadowFocusMinutes,
        diverged: (shadowDensity !== null && shadowDensity !== effectiveDensity)
          || (shadowFocusMinutes !== null && shadowFocusMinutes !== effectiveFocusMinutes),
        signalIds: [shadowDensitySignal?.id, shadowFocusSignal?.id]
          .filter((id): id is string => Boolean(id)),
      }
    : null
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
    ...(adaptation.applied
      ? [adaptation.reason === 'skip_streak'
          ? '已根据近期反馈降低密度并缩短专注'
          : '已根据近期反馈提高密度并延长专注']
      : []),
  ].join('；').slice(0, 2000)
  const contentBrief = effectiveDensity === 'concise'
    ? {
        ...brief,
        nextActions: brief.nextActions.slice(0, 2),
        attention: brief.attention.slice(0, 3),
      }
    : brief
  const contentSchedule = effectiveDensity === 'concise'
    ? { ...schedule, blocks: schedule.blocks.slice(0, 6) }
    : schedule
  const content = JSON.stringify({
    dateKey,
    generatedAt: now.toISOString(),
    density: effectiveDensity,
    adaptation,
    preferenceSignals,
    planConfidence,
    clarifications,
    brief: contentBrief,
    schedule: contentSchedule,
  }).slice(0, 50000)
  const metadata = JSON.stringify({
    type: 'daily_plan',
    dateKey,
    windowHours: 24,
    windowStart: config.start,
    windowEnd: config.end,
    density: effectiveDensity,
    focusMinutes: effectiveFocusMinutes,
    adaptation: {
      applied: adaptation.applied,
      reason: adaptation.reason,
      doneCount: adaptation.doneCount,
      skipCount: adaptation.skipCount,
    },
    planConfidence,
    preferenceSignals,
    clarification,
    preferenceShadow,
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
  void dispatchPersonalPush(agentId, 'daily_plan', dateKey, {
    dateKey,
    itemId: item.id,
    title: `今日计划 · ${dateKey}`,
    summary,
    priority,
    density: effectiveDensity,
    focusMinutes: effectiveFocusMinutes,
    focusBlockCount: focusBlocks.length,
  }, now).catch(() => {})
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
