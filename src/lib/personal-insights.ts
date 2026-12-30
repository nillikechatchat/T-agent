import { db } from '@/lib/db'
import { resolveActiveScheduleMutes } from '@/lib/personal-schedule-mutes'

export interface DailyPlanTrendEntry {
  dateKey: string
  delivered: boolean
  outcome: 'done' | 'skip' | 'pending'
  density: string
  focusMinutes: number | null
  adaptationReason: string
}

export interface PersonalInsights {
  agentId: string
  generatedAt: string
  windowDays: number
  dailyPlan: {
    delivered: number
    done: number
    skipped: number
    completionRate: number
    trend: DailyPlanTrendEntry[]
    adaptations: Array<{ dateKey: string; reason: string; density: string }>
  }
  inbox: {
    total: number
    pending: number
    done: number
    archived: number
    convertedToTasks: number
  }
  goals: {
    active: number
    stepsCompleted: number
  }
  schedule: {
    acceptedBlocks: number
    activeMutes: number
  }
  flywheel: {
    pendingCandidates: number
    byCategory: Array<{ category: string; count: number }>
    recent: Array<{
      id: string
      category: string
      source: string
      summary: string
      createdAt: string
    }>
  }
  insights: string[]
}

const ADAPTATION_LABELS: Record<string, string> = {
  skip_streak: '降低密度并缩短专注',
  done_streak: '提高密度并延长专注',
}

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

export function derivePersonalInsights(input: {
  dailyPlan: Array<{
    dateKey: string
    delivered: boolean
    outcome: 'done' | 'skip' | 'pending'
    density: string
    focusMinutes: number | null
    adaptationReason: string
  }>
  inbox: PersonalInsights['inbox']
  goals: PersonalInsights['goals']
  schedule: PersonalInsights['schedule']
  flywheel: PersonalInsights['flywheel']
}): string[] {
  const lines: string[] = []
  const judged = input.dailyPlan.filter((entry) => entry.outcome !== 'pending').length
  if (judged > 0) {
    const done = input.dailyPlan.filter((entry) => entry.outcome === 'done').length
    const skipped = judged - done
    lines.push(`每日计划完成率 ${Math.round((done / judged) * 100)}%（完成 ${done} / 跳过 ${skipped}）`)
  } else if (input.dailyPlan.some((entry) => entry.delivered)) {
    lines.push('每日计划已投递但还没有反馈，完成或跳过会回流到数据飞轮')
  }
  const adaptation = input.dailyPlan.find((entry) => entry.adaptationReason)
  if (adaptation) {
    lines.push(`${adaptation.dateKey} 自适应调整：${ADAPTATION_LABELS[adaptation.adaptationReason] || adaptation.adaptationReason}`)
  }
  if (input.schedule.activeMutes > 0) {
    lines.push(`${input.schedule.activeMutes} 个目标步骤处于静音，到期后会自动恢复排期`)
  }
  if (input.inbox.convertedToTasks > 0) {
    lines.push(`${input.inbox.convertedToTasks} 条收件箱事件已转为任务并进入执行队列`)
  }
  if (input.flywheel.pendingCandidates > 0) {
    lines.push(`${input.flywheel.pendingCandidates} 条评估候选待进入下一轮进化评估`)
  }
  if (lines.length === 0) {
    lines.push('数据飞轮还在收集样本：完成一次每日计划或处理收件箱事件即可回流')
  }
  return lines.slice(0, 6)
}

function readJsonObject(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

export async function buildPersonalInsights(
  agentId: string,
  options: { now?: Date; windowDays?: number } = {}
): Promise<PersonalInsights> {
  const now = options.now ?? new Date()
  const windowDays = Math.min(90, Math.max(1, Math.floor(options.windowDays ?? 14)))
  const windowStart = new Date(now.getTime() - windowDays * 86_400_000)
  const trendDays = Math.min(windowDays, 7)
  const todayKeys: string[] = []
  for (let offset = trendDays - 1; offset >= 0; offset -= 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    todayKeys.push(localDateKey(day))
  }

  const [planItems, pendingInbox, doneInbox, archivedInbox, activeGoals, completedSteps, acceptedBlocks, mutes, pendingCandidates, groupedCandidates, pendingList] = await Promise.all([
    db.personalInboxItem.findMany({
      where: {
        agentId,
        source: 'manual',
        externalId: { startsWith: 'daily-plan:' },
        createdAt: { gte: windowStart },
      },
      orderBy: { createdAt: 'desc' },
      take: 120,
      select: { externalId: true, status: true, metadata: true },
    }),
    db.personalInboxItem.count({ where: { agentId, status: { in: ['unread', 'reading', 'snoozed'] } } }),
    db.personalInboxItem.count({ where: { agentId, status: 'done' } }),
    db.personalInboxItem.count({ where: { agentId, status: 'archived' } }),
    db.personalGoal.count({ where: { agentId, status: { in: ['active', 'waiting_user'] } } }),
    db.personalGoalStep.count({
      where: {
        goal: { agentId },
        status: 'completed',
        completedAt: { gte: windowStart },
      },
    }).catch(() => 0),
    db.task.count({ where: { agentId, description: { contains: '[schedule-block:' } } }),
    resolveActiveScheduleMutes(agentId, now).catch(() => []),
    db.evaluationCandidate.count({ where: { agentId, status: 'pending' } }),
    db.evaluationCandidate.groupBy({
      by: ['category'],
      where: { agentId, status: 'pending' },
      _count: { _all: true },
    }).catch(() => [] as Array<{ category: string; _count: { _all: number } }>),
    db.evaluationCandidate.findMany({
      where: { agentId, status: 'pending' },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: { id: true, category: true, source: true, inputSummary: true, createdAt: true },
    }).catch(() => [] as Array<{
      id: string
      category: string
      source: string
      inputSummary: string
      createdAt: Date
    }>),
  ])

  const planByDate = new Map<string, DailyPlanTrendEntry>()
  const adaptations: Array<{ dateKey: string; reason: string; density: string }> = []
  for (const item of planItems) {
    const metadata = readJsonObject(item.metadata)
    const dateKey = typeof metadata.dateKey === 'string'
      ? metadata.dateKey
      : (item.externalId || '').replace('daily-plan:', '')
    if (!dateKey || planByDate.has(dateKey)) continue
    const feedback = metadata.dailyPlanFeedback && typeof metadata.dailyPlanFeedback === 'object'
      ? metadata.dailyPlanFeedback as Record<string, unknown>
      : null
    const outcome = (feedback?.action === 'done' || feedback?.action === 'skip')
      ? feedback.action
      : item.status === 'done'
        ? 'done'
        : item.status === 'archived'
          ? 'skip'
          : 'pending'
    const adaptation = metadata.adaptation && typeof metadata.adaptation === 'object'
      ? metadata.adaptation as Record<string, unknown>
      : null
    const adaptationReason = adaptation?.applied === true && typeof adaptation.reason === 'string'
      ? adaptation.reason
      : ''
    const density = typeof metadata.density === 'string' ? metadata.density : 'standard'
    planByDate.set(dateKey, {
      dateKey,
      delivered: true,
      outcome,
      density,
      focusMinutes: typeof metadata.focusMinutes === 'number' ? metadata.focusMinutes : null,
      adaptationReason,
    })
    if (adaptationReason) adaptations.push({ dateKey, reason: adaptationReason, density })
  }
  const trend = todayKeys.map((dateKey) => planByDate.get(dateKey) ?? {
    dateKey,
    delivered: false,
    outcome: 'pending' as const,
    density: '',
    focusMinutes: null,
    adaptationReason: '',
  })
  const done = trend.filter((entry) => entry.outcome === 'done').length
  const skipped = trend.filter((entry) => entry.outcome === 'skip').length
  const judged = done + skipped

  const inbox = {
    total: pendingInbox + doneInbox + archivedInbox,
    pending: pendingInbox,
    done: doneInbox,
    archived: archivedInbox,
    convertedToTasks: groupedCandidates
      .filter((row) => row.category.startsWith('personal_inbox_'))
      .reduce((total, row) => total + row._count._all, 0),
  }
  const goals = { active: activeGoals, stepsCompleted: completedSteps }
  const schedule = { acceptedBlocks, activeMutes: mutes.length }
  const flywheel = {
    pendingCandidates,
    byCategory: groupedCandidates
      .map((row) => ({ category: row.category, count: row._count._all }))
      .sort((left, right) => right.count - left.count)
      .slice(0, 6),
    recent: pendingList.map((candidate) => ({
      id: candidate.id,
      category: candidate.category,
      source: candidate.source,
      summary: candidate.inputSummary.slice(0, 160),
      createdAt: candidate.createdAt.toISOString(),
    })),
  }

  return {
    agentId,
    generatedAt: now.toISOString(),
    windowDays,
    dailyPlan: {
      delivered: planByDate.size,
      done,
      skipped,
      completionRate: judged === 0 ? 0 : Math.round((done / judged) * 100),
      trend,
      adaptations: adaptations.slice(0, 7),
    },
    inbox,
    goals,
    schedule,
    flywheel,
    insights: derivePersonalInsights({
      dailyPlan: trend,
      inbox,
      goals,
      schedule,
      flywheel,
    }),
  }
}
