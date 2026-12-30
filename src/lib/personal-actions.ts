import { db } from '@/lib/db'
import {
  loadDailyPlanConfig,
  type DailyPlanConfig,
  type DailyPlanDensity,
} from '@/lib/personal-daily-plan-prefs'
import { buildPersonalInsights } from '@/lib/personal-insights'
import { buildPersonalSchedule } from '@/lib/personal-schedule'

export type PersonalActionPriority = 'urgent' | 'high' | 'medium' | 'low'

export type PersonalActionKind =
  | 'daily_plan'
  | 'daily_plan_density'
  | 'goal_advance'
  | 'goal_retry'
  | 'goal_confirm'
  | 'schedule_accept'
  | 'inbox_convert'

export interface PersonalNextAction {
  id: string
  kind: PersonalActionKind
  title: string
  detail: string
  priority: PersonalActionPriority
  method: 'POST' | 'PUT' | 'PATCH'
  endpoint: string
  body: Record<string, unknown>
}

export interface PersonalActionPlan {
  agentId: string
  generatedAt: string
  actions: PersonalNextAction[]
}

const PRIORITY_ORDER: Record<PersonalActionPriority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

const PRIORITY_VALUES: PersonalActionPriority[] = ['low', 'medium', 'high', 'urgent']
const DENSITY_LADDER: DailyPlanDensity[] = ['concise', 'standard', 'detailed']
const MAX_ACTIONS = 6

function localDateKey(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
}

function normalizePriority(value: string): PersonalActionPriority {
  return PRIORITY_VALUES.includes(value as PersonalActionPriority)
    ? value as PersonalActionPriority
    : 'medium'
}

function formatBlockTime(iso: string, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      timeZone,
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(iso))
  } catch {
    return iso.slice(0, 16).replace('T', ' ')
  }
}

function lowerDensityConfig(config: DailyPlanConfig) {
  const index = DENSITY_LADDER.indexOf(config.density)
  const density = DENSITY_LADDER[Math.max(0, index - 1)]
  const focusMinutes = Math.max(20, config.focusMinutes - 10)
  return { density, focusMinutes }
}

/**
 * 从简报、目标、排期、收件箱与飞轮数据确定性推导下一步行动。
 * 每条行动都对应一个已有的写接口，由工作台在用户点击后执行。
 */
export async function buildPersonalActions(
  agentId: string,
  options: { now?: Date } = {}
): Promise<PersonalActionPlan> {
  const now = options.now ?? new Date()
  const todayKey = localDateKey(now)
  const agent = await db.agent.findUnique({
    where: { id: agentId },
    select: { createdBy: true },
  }).catch(() => null)
  const ownerId = agent?.createdBy || ''

  const [insights, schedule, goals, urgentItem, dailyConfig] = await Promise.all([
    buildPersonalInsights(agentId, { now, windowDays: 14 }),
    buildPersonalSchedule(agentId, { now, days: 2, focusMinutes: 50 }).catch(() => null),
    db.personalGoal.findMany({
      where: { agentId, status: { in: ['active', 'waiting_user'] } },
      orderBy: [{ priority: 'desc' }, { deadline: 'asc' }],
      include: { steps: { orderBy: { position: 'asc' } } },
      take: 8,
    }).catch(() => []),
    db.personalInboxItem.findFirst({
      where: {
        agentId,
        status: { in: ['unread', 'reading'] },
        priority: { in: ['urgent', 'high'] },
      },
      orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }, { occurredAt: 'desc' }],
      select: { id: true, title: true, priority: true },
    }).catch(() => null),
    ownerId ? loadDailyPlanConfig(ownerId).catch(() => null) : Promise.resolve(null),
  ])

  const actions: PersonalNextAction[] = []
  const push = (action: PersonalNextAction) => {
    if (!actions.some((existing) => existing.id === action.id)) actions.push(action)
  }

  if (dailyConfig?.enabled !== false) {
    const today = insights.dailyPlan.trend.find((entry) => entry.dateKey === todayKey)
    if (today && !today.delivered) {
      push({
        id: `daily-plan:${todayKey}`,
        kind: 'daily_plan',
        title: '投递今日计划',
        detail: '今天还没有每日计划，一键把今日简报和建议专注块送进统一收件箱。',
        priority: 'high',
        method: 'POST',
        endpoint: `/api/agents/${agentId}/personal/daily-plan`,
        body: {},
      })
    }
  }

  if (dailyConfig && insights.weekly.riskLevel === 'risk') {
    const next = lowerDensityConfig(dailyConfig)
    if (next.density !== dailyConfig.density || next.focusMinutes !== dailyConfig.focusMinutes) {
      push({
        id: `daily-plan-density:${todayKey}`,
        kind: 'daily_plan_density',
        title: '降低每日计划密度',
        detail: `${insights.weekly.message || '本周计划完成率偏低'}。将密度从 ${dailyConfig.density} 调整为 ${next.density}，专注时长调整为 ${next.focusMinutes} 分钟。`,
        priority: 'high',
        method: 'PUT',
        endpoint: `/api/agents/${agentId}/personal/daily-plan/prefs`,
        body: { ...dailyConfig, ...next },
      })
    }
  }

  for (const goal of goals) {
    const steps = goal.steps
    if (steps.some((step) => step.status === 'running')) continue
    const priority = normalizePriority(goal.priority)
    const failed = steps.find((step) => step.status === 'failed')
    if (failed) {
      push({
        id: `goal-retry:${goal.id}:${failed.id}`,
        kind: 'goal_retry',
        title: '重试失败的步骤',
        detail: `目标「${goal.title}」的步骤「${failed.title}」验收失败，重试会保留已完成步骤并重新执行该步骤。`,
        priority,
        method: 'POST',
        endpoint: `/api/agents/${agentId}/personal/goals/${goal.id}/retry`,
        body: { stepId: failed.id },
      })
      continue
    }
    if (goal.status === 'waiting_user') {
      push({
        id: `goal-confirm:${goal.id}`,
        kind: 'goal_confirm',
        title: '确认并开始执行目标',
        detail: `目标「${goal.title}」在等待你的确认，确认后切换到自动推进模式。`,
        priority,
        method: 'PATCH',
        endpoint: `/api/agents/${agentId}/personal/goals/${goal.id}`,
        body: { status: 'active' },
      })
      continue
    }
    const nextStep = steps.find((step) => step.status === 'pending')
    if (
      goal.status === 'active'
      && nextStep
      && goal.autonomyLevel !== 'suggest'
      && new Date(goal.nextReviewAt).getTime() <= now.getTime()
    ) {
      push({
        id: `goal-advance:${goal.id}:${nextStep.id}`,
        kind: 'goal_advance',
        title: '推进下一个目标步骤',
        detail: `目标「${goal.title}」下一步是「${nextStep.title}」。`,
        priority,
        method: 'POST',
        endpoint: `/api/agents/${agentId}/personal/goals/${goal.id}/advance`,
        body: {},
      })
    }
  }

  if (schedule) {
    const candidate = schedule.blocks
      .filter((block) => (
        block.kind === 'focus'
        && block.suggestion
        && new Date(block.startAt).getTime() > now.getTime()
      ))
      .sort((left, right) => (
        PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority]
        || left.startAt.localeCompare(right.startAt)
      ))[0]
    if (candidate) {
      push({
        id: `schedule:${candidate.goalId}:${candidate.stepId}:${candidate.startAt}`,
        kind: 'schedule_accept',
        title: '接受建议专注时间块',
        detail: `为「${candidate.title}」安排 ${candidate.minutes} 分钟专注（${formatBlockTime(candidate.startAt, schedule.timezone)}）。`,
        priority: normalizePriority(candidate.priority),
        method: 'POST',
        endpoint: `/api/agents/${agentId}/personal/schedule/accept`,
        body: {
          goalId: candidate.goalId,
          stepId: candidate.stepId,
          startAt: candidate.startAt,
          endAt: candidate.endAt,
        },
      })
    }
  }

  if (urgentItem) {
    push({
      id: `inbox-convert:${urgentItem.id}`,
      kind: 'inbox_convert',
      title: '把高优先级事件转为任务',
      detail: `收件箱事件「${urgentItem.title.slice(0, 80)}」优先级为 ${urgentItem.priority}，转为任务后进入执行队列。`,
      priority: urgentItem.priority === 'urgent' ? 'urgent' : 'high',
      method: 'POST',
      endpoint: `/api/agents/${agentId}/personal/inbox/${urgentItem.id}/convert`,
      body: {},
    })
  }

  return {
    agentId,
    generatedAt: now.toISOString(),
    actions: actions
      .sort((left, right) => PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority])
      .slice(0, MAX_ACTIONS),
  }
}
