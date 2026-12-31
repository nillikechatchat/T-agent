import { db } from '@/lib/db'
import {
  assessPersonalWeeklyRiskWithMoonBit,
  evaluatePatrolPolicyExperimentWithMoonBit,
  evaluatePatrolPolicyVersionsWithMoonBit,
  recommendPatrolPolicyWithMoonBit,
  selectPatrolPolicyExperimentCandidateWithMoonBit,
} from '@/lib/constraint/moonbit-runtime'
import {
  DEFAULT_INBOX_PATROL_POLICY,
  getInboxPatrolOverview,
} from '@/lib/personal-inbox-patrol'
import {
  derivePersonalExplorationBudget,
  summarizeExplorationBudget,
  type PersonalExplorationBudget,
} from '@/lib/personal-exploration-budget'
import {
  buildPersonalReminderReplay,
  type ReminderReplayReport,
} from '@/lib/personal-reminder-replay'
import {
  inboxPatrolExperimentTimeState,
  inboxPatrolRecommendationConfidence,
  summarizeInboxPatrolPolicyExperiment,
  summarizeInboxPatrolPolicyExperimentSeries,
  summarizeInboxPatrolPolicyVersions,
  buildInboxPatrolBanditHistory,
  buildInboxPatrolCandidateContexts,
  type InboxPatrolPolicyExperimentEvaluation,
  type InboxPatrolPolicyExperimentSeriesCandidate,
  type InboxPatrolPolicyExperimentView,
  type InboxPatrolPolicyRecommendation,
  type InboxPatrolPolicyRevision,
  type InboxPatrolPolicyVersionEvaluation,
} from '@/lib/personal-patrol-policy'
import { resolveActiveScheduleMutes } from '@/lib/personal-schedule-mutes'
import {
  buildPersonalPreferenceMemory,
  type PersonalPreferenceMemory,
} from '@/lib/personal-preference-memory'
import {
  buildPersonalPreferenceReplay,
  type PreferenceReplayReport,
} from '@/lib/personal-preference-replay'
import {
  buildPersonalGoalReplay,
  type GoalReplayReport,
} from '@/lib/personal-goal-replay'

export interface DailyPlanTrendEntry {
  dateKey: string
  delivered: boolean
  outcome: 'done' | 'skip' | 'pending'
  density: string
  focusMinutes: number | null
  adaptationReason: string
}

export interface WeeklyPlanBucket {
  startDate: string
  endDate: string
  delivered: number
  done: number
  skipped: number
  completionRate: number
}

export interface WeeklyPlanComparison {
  current: WeeklyPlanBucket
  previous: WeeklyPlanBucket
  completionRateDelta: number
  riskLevel: 'none' | 'watch' | 'risk'
  message: string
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
  weekly: WeeklyPlanComparison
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
  patrol: {
    runs: number
    scanned: number
    triaged: number
    autoApplied: number
    pendingConfirm: number
    applyCandidates: number
    waiting: number
    autoApplyRate: number
    lastRunAt: string
    deliveryPending: number
    byAction: {
      archive: { applied: number; waiting: number; adoptionRate: number }
      task: { applied: number; waiting: number; adoptionRate: number }
    }
    bySource: Array<{
      source: string
      applied: number
      waiting: number
      adoptionRate: number
    }>
    recommendation: InboxPatrolPolicyRecommendation
    policyVersion: number
    policyHistory: InboxPatrolPolicyRevision[]
    policyEffect: InboxPatrolPolicyVersionEvaluation
    experiment?: {
      active: InboxPatrolPolicyExperimentView | null
      history: InboxPatrolPolicyExperimentView[]
    }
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
  preferenceMemory?: PersonalPreferenceMemory
  preferenceReplay?: PreferenceReplayReport
  goalReplay?: GoalReplayReport
  reminderReplay?: ReminderReplayReport
  explorationBudget?: PersonalExplorationBudget
  insights: string[]
}

const ADAPTATION_LABELS: Record<string, string> = {
  skip_streak: '降低密度并缩短专注',
  done_streak: '提高密度并延长专注',
}

const PRIORITY_LABELS: Record<string, string> = {
  urgent: '紧急及以上',
  high: '高及以上',
  medium: '中及以上',
  low: '全部优先级',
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
  patrol?: PersonalInsights['patrol']
  flywheel: PersonalInsights['flywheel']
  weeklyMessage?: string
  goalReplay?: GoalReplayReport
  reminderReplay?: ReminderReplayReport
  explorationBudget?: PersonalExplorationBudget
}): string[] {
  const lines: string[] = []
  if (input.weeklyMessage) lines.push(input.weeklyMessage)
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
  if (input.explorationBudget && input.explorationBudget.percent !== 100) {
    lines.push(`巡检实验${input.explorationBudget.statement}`)
  }
  const reminderEntry = input.reminderReplay?.replays[0]
  if (reminderEntry?.verdict === 'not_beneficial') {
    lines.push(`提醒频率离线回放显示降频未显示收益，自动降频已被拦截（置信度 ${reminderEntry.confidence}%）`)
  } else if (reminderEntry?.verdict === 'promising') {
    lines.push(`提醒频率离线回放支持在负反馈后降频（置信度 ${reminderEntry.confidence}%）`)
  }
  if (input.goalReplay && input.goalReplay.replays.length > 0) {
    const held = input.goalReplay.replays.filter((entry) => entry.suppressed)
    const supportive = input.goalReplay.replays.find((entry) => entry.verdict === 'promising')
    if (held.length > 0) {
      const titles = held.slice(0, 2).map((entry) => `「${entry.goalTitle}」`).join('、')
      lines.push(`${held.length} 个目标的自动推进被离线回放暂缓：${titles}执行成功率偏低，建议先重试或调整计划`)
    } else if (supportive) {
      lines.push(`目标离线回放支持继续自动推进「${supportive.goalTitle}」（判定 ${supportive.judgedAttempts} 次，置信度 ${supportive.confidence}%）`)
    }
  }
  if (input.patrol && input.patrol.runs > 0) {
    const waiting = input.patrol.waiting
    if (waiting > 0) {
      lines.push(`最近 ${input.patrol.runs} 次巡检自动应用 ${input.patrol.autoApplied} 条，仍有 ${waiting} 条建议待处理`)
    } else if (input.patrol.autoApplied > 0) {
      lines.push(`最近 ${input.patrol.runs} 次巡检自动应用 ${input.patrol.autoApplied} 条低风险建议并回流 RSI`)
    } else {
      lines.push(`最近 ${input.patrol.runs} 次巡检完成 ${input.patrol.triaged} 条分诊，暂无待确认建议`)
    }
    const recommendation = input.patrol.recommendation
    const recommendationConfidence = inboxPatrolRecommendationConfidence(recommendation)
    if (recommendationConfidence >= 45) {
      if (recommendation.minPriority !== recommendation.currentMinPriority) {
        lines.push(`巡检建议将自动应用阈值调整为${PRIORITY_LABELS[recommendation.minPriority] || recommendation.minPriority}（置信度 ${recommendationConfidence}%）`)
      } else {
        lines.push(`巡检建议采用细粒度自动应用策略（置信度 ${recommendationConfidence}%）`)
      }
    }
    const effect = input.patrol.policyEffect
    if (effect?.status === 'regressed') {
      lines.push(
        `策略 v${effect.currentVersion} 自动覆盖率 ${effect.currentAdoptionRate}%，`
        + `较 v${effect.baselineVersion} 下降 ${Math.abs(effect.delta ?? 0)} 个百分点，`
        + `${effect.rollbackVersion !== null ? '建议回滚' : '暂无可回滚快照'}（置信度 ${effect.confidence}%）`
      )
    } else if (effect?.status === 'improving' && effect.delta !== null) {
      lines.push(
        `策略 v${effect.currentVersion} 自动覆盖率 ${effect.currentAdoptionRate}%，`
        + `较 v${effect.baselineVersion} 提升 ${effect.delta} 个百分点`
      )
    }
    const experiment = input.patrol.experiment?.active
    if (experiment) {
      const evaluation = experiment.evaluation
      const series = evaluation.series
      if (series && evaluation.reasonCode === 'max_duration_reached') {
        lines.push(
          `巡检多候选实验已运行 ${evaluation.elapsedDays}/${evaluation.maxDurationDays} 天，`
          + `已探索 ${series.exploredCandidates}/${series.totalCandidates} 个候选，`
          + `达到最长运行期限，建议停止实验并保留控制策略（置信度 ${evaluation.confidence}%）`
        )
      } else if (series && evaluation.decision === 'adopt') {
        const candidateId = series.recommendedCandidateId || evaluation.candidateMetrics.candidateId || '最佳候选'
        lines.push(
          `巡检多候选实验候选 ${candidateId} 质量分 ${evaluation.candidateQualityScore}，`
          + `较控制组 ${evaluation.controlQualityScore} 提升 ${evaluation.qualityDelta} 分，`
          + `${series.earlyConverged ? '已提前收敛，' : ''}建议采纳该候选（置信度 ${evaluation.confidence}%）`
        )
      } else if (series && evaluation.decision === 'discard') {
        const candidateId = evaluation.candidateMetrics.candidateId || '最佳候选'
        lines.push(
          `巡检多候选实验全部候选出现回归，最佳候选 ${candidateId} 质量分 ${evaluation.candidateQualityScore}，`
          + `较控制组 ${evaluation.controlQualityScore} 下降 ${Math.abs(evaluation.qualityDelta)} 分，`
          + `建议停止实验（置信度 ${evaluation.confidence}%）`
        )
      } else if (series) {
        lines.push(
          `巡检多候选实验运行中（最长 ${evaluation.maxDurationDays} 天，剩余 ${evaluation.remainingDays} 天）：`
          + `已探索 ${series.exploredCandidates}/${series.totalCandidates} 个候选，`
          + `下一步${series.action === 'switch' ? '切换' : '继续'}候选 ${series.selectedCandidateId || '-'}`
          + `（${evaluation.reasonCode}，置信度 ${evaluation.confidence}%）`
        )
      } else if (evaluation.reasonCode === 'max_duration_reached') {
        lines.push(
          `巡检 A/B 实验已运行 ${evaluation.elapsedDays}/${evaluation.maxDurationDays} 天，`
          + `达到最长运行期限，建议停止实验并保留控制策略（置信度 ${evaluation.confidence}%）`
        )
      } else if (evaluation.decision === 'adopt') {
        lines.push(
          `巡检 A/B 实验候选质量分 ${evaluation.candidateQualityScore}，`
          + `较控制组 ${evaluation.controlQualityScore} 提升 ${evaluation.qualityDelta} 分，建议采纳候选（置信度 ${evaluation.confidence}%）`
        )
      } else if (evaluation.decision === 'discard') {
        lines.push(
          `巡检 A/B 实验候选质量分 ${evaluation.candidateQualityScore}，`
          + `较控制组 ${evaluation.controlQualityScore} 下降 ${Math.abs(evaluation.qualityDelta)} 分，建议停止实验（置信度 ${evaluation.confidence}%）`
        )
      } else {
        lines.push(
          `巡检 A/B 实验运行中（最长 ${evaluation.maxDurationDays} 天，剩余 ${evaluation.remainingDays} 天）：`
          + `控制组覆盖率 ${evaluation.controlAdoptionRate}%，`
          + `候选组 ${evaluation.candidateAdoptionRate}%，继续收集样本（置信度 ${evaluation.confidence}%）`
        )
      }
    }
  }
  if (input.flywheel.pendingCandidates > 0) {
    lines.push(`${input.flywheel.pendingCandidates} 条评估候选待进入下一轮进化评估`)
  }
  if (lines.length === 0) {
    lines.push('数据飞轮还在收集样本：完成一次每日计划或处理收件箱事件即可回流')
  }
  return lines.slice(0, 6)
}

function summarizeWeek(days: DailyPlanTrendEntry[]): WeeklyPlanBucket {
  const delivered = days.filter((day) => day.delivered).length
  const done = days.filter((day) => day.outcome === 'done').length
  const skipped = days.filter((day) => day.outcome === 'skip').length
  const judged = done + skipped
  return {
    startDate: days[0]?.dateKey ?? '',
    endDate: days[days.length - 1]?.dateKey ?? '',
    delivered,
    done,
    skipped,
    completionRate: judged === 0 ? 0 : Math.round((done / judged) * 100),
  }
}

/**
 * 对比最近 7 天与之前 7 天的每日计划完成率：
 * 样本充足时，较上周下降 >= 20 个百分点判为 risk，小幅下降判为 watch；
 * 本周完成率低于 50% 且至少有 3 次判定也会标记 risk。
 */
export function compareWeeklyPlanProgress(days: DailyPlanTrendEntry[]): WeeklyPlanComparison {
  const ordered = [...days].sort((left, right) => left.dateKey.localeCompare(right.dateKey)).slice(-14)
  const currentDays = ordered.slice(-7)
  const previousDays = ordered.slice(0, Math.max(0, ordered.length - 7))
  const current = summarizeWeek(currentDays)
  const previous = summarizeWeek(previousDays)
  const riskDecision = assessPersonalWeeklyRiskWithMoonBit({
    currentDone: current.done,
    currentSkipped: current.skipped,
    previousDone: previous.done,
    previousSkipped: previous.skipped,
  })
  const completionRateDelta = riskDecision.completionRateDelta
  const riskLevel = riskDecision.riskLevel
  let message = ''
  if (riskDecision.reasonCode === 'weekly_drop_risk' || riskDecision.reasonCode === 'weekly_drop_watch') {
    message = `本周每日计划完成率 ${current.completionRate}%，较上周下降 ${Math.abs(completionRateDelta)} 个百分点，${riskDecision.reasonCode === 'weekly_drop_risk' ? '建议降低密度或缩短专注时长' : '继续观察'}`
  }
  if (riskDecision.reasonCode === 'low_completion_rate') {
    message = `本周每日计划完成率仅 ${current.completionRate}%，低于 50%，建议降低密度或缩短专注时长`
  }
  return { current, previous, completionRateDelta, riskLevel, message }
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
  const goalReplayWindowDays = Math.min(365, Math.max(windowDays, 90))
  const goalReplayStart = new Date(now.getTime() - goalReplayWindowDays * 86_400_000)
  const planLookbackStart = new Date(now.getTime() - Math.max(windowDays, 14) * 86_400_000)
  const trendDays = Math.min(windowDays, 7)
  const todayKeys: string[] = []
  for (let offset = trendDays - 1; offset >= 0; offset -= 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    todayKeys.push(localDateKey(day))
  }

  const [planItems, pendingInbox, doneInbox, archivedInbox, activeGoals, completedSteps, acceptedBlocks, mutes, pendingCandidates, groupedCandidates, pendingList, patrolExperimentOutcomes, patrolOverview, goalReplaySteps] = await Promise.all([
    db.personalInboxItem.findMany({
      where: {
        agentId,
        source: 'manual',
        externalId: { startsWith: 'daily-plan:' },
        createdAt: { gte: planLookbackStart },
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
    db.evaluationCandidate.findMany({
      where: {
        agentId,
        category: 'personal_patrol_experiment',
        outcome: { contains: '"sourceId":"' },
      },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { outcome: true },
    }).catch(() => [] as Array<{ outcome: string }>),
    getInboxPatrolOverview(agentId, 10).catch(() => null),
    db.personalGoalStep.findMany({
      where: {
        goal: { agentId, status: { in: ['active', 'waiting_user'] } },
        status: { in: ['completed', 'failed'] },
        startedAt: { gte: goalReplayStart },
      },
      orderBy: { startedAt: 'asc' },
      take: 400,
      select: {
        goalId: true,
        title: true,
        status: true,
        startedAt: true,
        goal: { select: { title: true } },
      },
    }).catch(() => [] as Array<{
      goalId: string
      title: string
      status: string
      startedAt: Date | null
      goal: { title: string }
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
  const comparisonDays: DailyPlanTrendEntry[] = []
  for (let offset = 13; offset >= 0; offset -= 1) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset)
    const dateKey = localDateKey(day)
    comparisonDays.push(planByDate.get(dateKey) ?? {
      dateKey,
      delivered: false,
      outcome: 'pending',
      density: '',
      focusMinutes: null,
      adaptationReason: '',
    })
  }
  const weekly = compareWeeklyPlanProgress(comparisonDays)
  const patrolHistory = patrolOverview?.history ?? []
  const preferenceMemory = await buildPersonalPreferenceMemory(agentId, {
    now,
    windowDays: Math.max(windowDays, 30),
    patrolHistory,
  }).catch(() => null)
  const preferenceReplay = await buildPersonalPreferenceReplay(agentId, {
    now,
    windowDays: Math.max(windowDays, 30),
    memory: preferenceMemory,
  }).catch(() => null)
  const goalReplay = await buildPersonalGoalReplay(agentId, {
    now,
    windowDays: goalReplayWindowDays,
    rows: goalReplaySteps.map((step) => ({
      goalId: step.goalId,
      goalTitle: step.goal?.title ?? '',
      stepTitle: step.title,
      status: step.status,
      startedAt: step.startedAt,
    })),
  }).catch(() => null)
  const explorationBudget = derivePersonalExplorationBudget({
    preferenceReplay,
    goalReplay,
  })
  const reminderReplay = await buildPersonalReminderReplay(agentId, { now }).catch(() => null)
  const patrolPolicy = patrolOverview?.policy ?? { ...DEFAULT_INBOX_PATROL_POLICY }
  const policyHistory = patrolOverview?.policyHistory ?? []
  const patrolRuns = patrolHistory.filter((entry) => {
    const ranAt = new Date(entry.ranAt).getTime()
    return Number.isFinite(ranAt) && ranAt >= windowStart.getTime()
  })
  const latestPatrol = patrolRuns[0] ?? patrolHistory[0]
  const autoApplied = patrolRuns.reduce(
    (total, entry) => total + Math.max(0, entry.autoApplied?.processed ?? 0),
    0
  )
  const pendingPatrol = latestPatrol?.pendingConfirm.length ?? 0
  const waitingItems = new Map<string, { actionType: string; source: string }>()
  for (const item of [
    ...(latestPatrol?.pendingConfirm ?? []),
    ...(latestPatrol?.applyCandidates ?? []),
  ]) {
    if (!waitingItems.has(item.itemId)) {
      waitingItems.set(item.itemId, {
        actionType: item.actionType,
        source: item.source || 'unknown',
      })
    }
  }
  const waitingPatrol = waitingItems.size
  const appliedArchive = patrolRuns.reduce(
    (total, entry) => total + Math.max(
      0,
      entry.autoApplied?.byAction?.archive ?? entry.autoApplied?.archived ?? 0
    ),
    0
  )
  const appliedTask = patrolRuns.reduce(
    (total, entry) => total + Math.max(
      0,
      entry.autoApplied?.byAction?.task ?? entry.autoApplied?.tasksCreated ?? 0
    ),
    0
  )
  let waitingArchive = 0
  let waitingTask = 0
  const waitingBySource = new Map<string, number>()
  for (const item of waitingItems.values()) {
    if (item.actionType === 'archive') waitingArchive += 1
    if (item.actionType === 'task') waitingTask += 1
    if (item.actionType === 'archive' || item.actionType === 'task') {
      waitingBySource.set(item.source, (waitingBySource.get(item.source) ?? 0) + 1)
    }
  }
  const appliedBySource = new Map<string, number>()
  for (const entry of patrolRuns) {
    for (const [source, count] of Object.entries(entry.autoApplied?.bySource ?? {})) {
      appliedBySource.set(source, (appliedBySource.get(source) ?? 0) + Math.max(0, count))
    }
  }
  const attributedBySource = Array.from(appliedBySource.values())
    .reduce((total, count) => total + count, 0)
  if (autoApplied > attributedBySource) {
    appliedBySource.set(
      'unknown',
      (appliedBySource.get('unknown') ?? 0) + autoApplied - attributedBySource
    )
  }
  const adoptionRate = (applied: number, waiting: number) => (
    applied + waiting === 0 ? 0 : Math.round((applied / (applied + waiting)) * 100)
  )
  const bySource = Array.from(new Set([
    ...appliedBySource.keys(),
    ...waitingBySource.keys(),
  ])).map((source) => ({
    source,
    applied: appliedBySource.get(source) ?? 0,
    waiting: waitingBySource.get(source) ?? 0,
    adoptionRate: adoptionRate(
      appliedBySource.get(source) ?? 0,
      waitingBySource.get(source) ?? 0
    ),
  })).sort((left, right) => (
    right.applied + right.waiting - left.applied - left.waiting
    || left.source.localeCompare(right.source)
  )).slice(0, 6)
  const recommendation = recommendPatrolPolicyWithMoonBit({
    autoEnabled: patrolPolicy.enabled,
    currentMinPriority: patrolPolicy.minPriority,
    archiveApplied: appliedArchive,
    taskApplied: appliedTask,
    archiveWaiting: waitingArchive,
    taskWaiting: waitingTask,
    currentAutoArchive: patrolPolicy.autoArchive,
    currentAutoTask: patrolPolicy.autoTask,
    currentArchiveMinPriority: patrolPolicy.archiveMinPriority ?? patrolPolicy.minPriority,
    currentTaskMinPriority: patrolPolicy.taskMinPriority ?? patrolPolicy.minPriority,
    currentSourceThresholds: Object.entries(patrolPolicy.sourceMinPriority ?? {}).map(
      ([source, minPriority]) => ({ source, minPriority })
    ),
    sourceStats: bySource.map((entry) => ({
      source: entry.source,
      applied: entry.applied,
      waiting: entry.waiting,
    })),
  })
  const policyVersionMetrics = summarizeInboxPatrolPolicyVersions(
    patrolHistory.filter((entry) => entry.policyExperiment?.arm !== 'candidate'),
    patrolPolicy.version
  )
  const policyVersionSignal = evaluatePatrolPolicyVersionsWithMoonBit({
    currentVersion: patrolPolicy.version,
    stats: policyVersionMetrics.map((metrics) => ({
      version: metrics.version,
      runs: metrics.runs,
      autoApplied: metrics.autoApplied,
      manualApplied: metrics.manualApplied,
      waiting: metrics.waiting,
      failed: metrics.failed,
    })),
  })
  const rollbackVersion = policyVersionSignal.rollbackVersion
    && policyHistory.some((revision) => revision.version === policyVersionSignal.rollbackVersion)
    ? policyVersionSignal.rollbackVersion
    : null
  const policyEffect: InboxPatrolPolicyVersionEvaluation = {
    ...policyVersionSignal,
    rollbackVersion,
    metrics: policyVersionMetrics,
  }
  const experimentRuns = patrolHistory.map((entry) => ({
    ...entry,
    ...(entry.policyExperiment
      ? {
          experiment: {
            id: entry.policyExperiment.id,
            arm: entry.policyExperiment.arm,
            ...(entry.policyExperiment.candidateId
              ? { candidateId: entry.policyExperiment.candidateId }
              : {}),
          },
        }
      : {}),
  }))
  const patrolBanditHistory = buildInboxPatrolBanditHistory(
    patrolOverview?.experiments ?? [],
    patrolExperimentOutcomes
  )
  const experimentViews: InboxPatrolPolicyExperimentView[] = (
    patrolOverview?.experiments ?? []
  ).slice(0, 4).map((experiment) => {
    if (
      experiment.candidates
      && experiment.candidates.length >= 2
    ) {
      const summary = summarizeInboxPatrolPolicyExperimentSeries(
        experiment,
        experimentRuns
      )
      const selection = selectPatrolPolicyExperimentCandidateWithMoonBit({
        experimentId: experiment.id,
        ...inboxPatrolExperimentTimeState(experiment, now),
        minRunsPerCandidate: 4,
        explorationBudgetPercent: explorationBudget.percent,
        currentCandidateId: summary.currentCandidateId,
        control: summary.control,
        candidates: summary.candidates.map((candidate) => ({
          candidateId: candidate.candidateId,
          runs: candidate.runs,
          autoApplied: candidate.autoApplied,
          manualApplied: candidate.manualApplied,
          waiting: candidate.waiting,
          failed: candidate.failed,
        })),
        history: patrolBanditHistory,
        contexts: buildInboxPatrolCandidateContexts(experiment),
      })
      const candidates: InboxPatrolPolicyExperimentSeriesCandidate[] = summary.candidates.map(
        (candidate) => {
          const prior = selection.evaluations.find(
            (evaluation) => evaluation.candidateId === candidate.candidateId
          )
          return {
            ...candidate,
            family: prior?.family ?? '',
            historySource: prior?.historySource ?? 'none',
            historyStatus: prior?.historyStatus ?? '',
            selected: candidate.candidateId === selection.selectedCandidateId,
            recommended: candidate.candidateId === selection.recommendedCandidateId,
          }
        }
      )
      const focus = candidates.find((candidate) => candidate.recommended)
        ?? candidates.find((candidate) => candidate.selected)
        ?? [...candidates].sort((left, right) => right.banditScore - left.banditScore)[0]
      const candidateMetrics = focus ?? {
        arm: 'candidate' as const,
        candidateId: '',
        runs: 0,
        scanned: 0,
        triaged: 0,
        autoApplied: 0,
        manualApplied: 0,
        waiting: 0,
        failed: 0,
        adoptionRate: 0,
        qualityScore: 0,
        adoptionDelta: 0,
        qualityDelta: 0,
        banditScore: 0,
      }
      const evaluation: InboxPatrolPolicyExperimentEvaluation = {
        experimentId: selection.experimentId,
        status: selection.status,
        decision: selection.decision,
        reasonCode: selection.reasonCode,
        confidence: selection.confidence,
        elapsedDays: selection.elapsedDays,
        maxDurationDays: selection.maxDurationDays,
        remainingDays: selection.remainingDays,
        expired: selection.expired,
        controlAdoptionRate: selection.controlAdoptionRate,
        candidateAdoptionRate: selection.candidateAdoptionRate,
        controlQualityScore: selection.controlQualityScore,
        candidateQualityScore: selection.candidateQualityScore,
        adoptionDelta: selection.adoptionDelta,
        qualityDelta: selection.qualityDelta,
        controlMetrics: summary.control,
        candidateMetrics,
        series: {
          action: selection.action,
          selectedCandidateId: selection.selectedCandidateId,
          recommendedCandidateId: selection.recommendedCandidateId,
          currentCandidateId: selection.currentCandidateId,
          earlyConverged: selection.earlyConverged,
          exploredCandidates: selection.exploredCandidates,
          totalCandidates: selection.totalCandidates,
          controlQualityScore: summary.controlQualityScore,
          candidates,
          calibration: selection.calibration,
          explorationBudget: summarizeExplorationBudget(explorationBudget),
        },
      }
      return { experiment, evaluation }
    }
    const metrics = summarizeInboxPatrolPolicyExperiment(experiment.id, experimentRuns)
    const controlMetrics = metrics.find((entry) => entry.arm === 'control') ?? {
      arm: 'control' as const,
      runs: 0,
      scanned: 0,
      triaged: 0,
      autoApplied: 0,
      manualApplied: 0,
      waiting: 0,
      failed: 0,
      adoptionRate: 0,
    }
    const candidateMetrics = metrics.find((entry) => entry.arm === 'candidate') ?? {
      arm: 'candidate' as const,
      runs: 0,
      scanned: 0,
      triaged: 0,
      autoApplied: 0,
      manualApplied: 0,
      waiting: 0,
      failed: 0,
      adoptionRate: 0,
    }
    const evaluationSignal = evaluatePatrolPolicyExperimentWithMoonBit({
      experimentId: experiment.id,
      ...inboxPatrolExperimentTimeState(experiment, now),
      stats: [controlMetrics, candidateMetrics].map((entry) => ({
        arm: entry.arm,
        runs: entry.runs,
        autoApplied: entry.autoApplied,
        manualApplied: entry.manualApplied,
        waiting: entry.waiting,
        failed: entry.failed,
      })),
    })
    const evaluation: InboxPatrolPolicyExperimentEvaluation = {
      ...evaluationSignal,
      controlMetrics,
      candidateMetrics,
    }
    return { experiment, evaluation }
  })
  const activeExperiment = experimentViews.find(
    (entry) => entry.experiment.status === 'running'
  ) ?? null
  const patrol = {
    runs: patrolRuns.length,
    scanned: patrolRuns.reduce((total, entry) => total + entry.scanned, 0),
    triaged: patrolRuns.reduce((total, entry) => total + entry.triaged, 0),
    autoApplied,
    pendingConfirm: pendingPatrol,
    applyCandidates: latestPatrol?.applyCandidates.length ?? 0,
    waiting: waitingPatrol,
    autoApplyRate: autoApplied + waitingPatrol === 0
      ? 0
      : Math.round((autoApplied / (autoApplied + waitingPatrol)) * 100),
    lastRunAt: latestPatrol?.ranAt ?? '',
    deliveryPending: pendingPatrol > 0 && !latestPatrol?.pushed ? 1 : 0,
    byAction: {
      archive: {
        applied: appliedArchive,
        waiting: waitingArchive,
        adoptionRate: adoptionRate(appliedArchive, waitingArchive),
      },
      task: {
        applied: appliedTask,
        waiting: waitingTask,
        adoptionRate: adoptionRate(appliedTask, waitingTask),
      },
    },
    bySource,
    recommendation,
    policyVersion: patrolPolicy.version,
    policyHistory,
    policyEffect,
    ...(experimentViews.length > 0
      ? {
          experiment: {
            active: activeExperiment,
            history: experimentViews,
          },
        }
      : {}),
  }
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
    weekly,
    inbox,
    goals,
    schedule,
    patrol,
    flywheel,
    ...(preferenceMemory ? { preferenceMemory } : {}),
    ...(preferenceReplay ? { preferenceReplay } : {}),
    ...(goalReplay && (goalReplay.replays.length > 0 || activeGoals > 0)
      ? { goalReplay }
      : {}),
    ...(reminderReplay && (reminderReplay.replays.length > 0 || reminderReplay.totalFeedback > 0)
      ? { reminderReplay }
      : {}),
    explorationBudget,
    insights: derivePersonalInsights({
      dailyPlan: trend,
      inbox,
      goals,
      schedule,
      patrol,
      flywheel,
      weeklyMessage: weekly.riskLevel === 'none' ? undefined : weekly.message,
      goalReplay: goalReplay ?? undefined,
      reminderReplay: reminderReplay ?? undefined,
      explorationBudget,
    }),
  }
}
