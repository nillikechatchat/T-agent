import { db } from '@/lib/db'
import { listActiveActionStates } from '@/lib/personal-action-states'
import { reviewPersonalCandidate } from '@/lib/personal-candidate-review'
import { pushDailyPlanForAgent } from '@/lib/personal-daily-plan'
import {
  loadDailyPlanConfig,
  saveDailyPlanConfig,
  type DailyPlanConfig,
  type DailyPlanDensity,
} from '@/lib/personal-daily-plan-prefs'
import {
  advancePersonalGoal,
  retryPersonalGoal,
  updatePersonalGoalStatus,
} from '@/lib/personal-goals'
import { convertInboxItemToTask } from '@/lib/personal-inbox'
import {
  adoptInboxPatrolExperiment,
  discardInboxPatrolExperiment,
  getInboxPatrolPolicy,
  rollbackInboxPatrolPolicy,
  runInboxPatrolForAgent,
  saveInboxPatrolPolicy,
  startInboxPatrolExperiment,
  startInboxPatrolExperimentSeries,
} from '@/lib/personal-inbox-patrol'
import {
  INBOX_PATROL_EXPERIMENT_DEFAULT_MAX_DURATION_DAYS,
  buildInboxPatrolExperimentCandidatePatches,
  buildInboxPatrolPolicyCandidate,
  buildInboxPatrolPolicyPatch,
  inboxPatrolRecommendationConfidence,
  type InboxPatrolPolicyPatch,
  type InboxPatrolPriority,
} from '@/lib/personal-patrol-policy'
import { buildPersonalInsights } from '@/lib/personal-insights'
import { acceptScheduleBlock, buildPersonalSchedule } from '@/lib/personal-schedule'
import { rankPersonalActionsWithMoonBit } from '@/lib/constraint/moonbit-runtime'
import { recordPersonalOutcome } from '@/lib/personal-flywheel'

export type PersonalActionPriority = 'urgent' | 'high' | 'medium' | 'low'

export type PersonalActionKind =
  | 'daily_plan'
  | 'daily_plan_density'
  | 'daily_plan_preference'
  | 'goal_advance'
  | 'goal_retry'
  | 'goal_confirm'
  | 'patrol_run'
  | 'patrol_policy'
  | 'patrol_policy_rollback'
  | 'patrol_experiment_start'
  | 'patrol_experiment_adopt'
  | 'patrol_experiment_discard'
  | 'candidate_accept'
  | 'schedule_accept'
  | 'inbox_convert'

export interface PersonalNextAction {
  id: string
  /** 稳定标识：跨刷新、跨日期用于延后/屏蔽同一类建议 */
  key: string
  kind: PersonalActionKind
  title: string
  detail: string
  priority: PersonalActionPriority
  method: 'POST' | 'PUT' | 'PATCH'
  endpoint: string
  body: Record<string, unknown>
  target: {
    goalId?: string
    stepId?: string
    itemId?: string
    candidateId?: string
    policyVersion?: number
    experimentId?: string
  }
}

export interface PersonalActionPlan {
  agentId: string
  generatedAt: string
  /** 当前被延后而隐藏的建议数量 */
  snoozed: number
  actions: PersonalNextAction[]
}

export type PersonalActionExecutionResult =
  | {
      ok: true
      actionId: string
      kind: PersonalActionKind
      result: Record<string, unknown>
    }
  | {
      ok: false
      reason: 'not_available' | 'failed'
      message: string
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
const PATROL_PRIORITY_LABELS: Record<InboxPatrolPriority, string> = {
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

  const [insights, schedule, goals, urgentItem, dailyConfig, pendingCandidate] = await Promise.all([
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
    db.evaluationCandidate.findFirst({
      where: { agentId, status: 'pending' },
      orderBy: { createdAt: 'desc' },
      select: { id: true, category: true, inputSummary: true },
    }).catch(() => null),
  ])

  const actions: PersonalNextAction[] = []
  const rankingMeta = new Map<string, { staleMinutes: number; withinHour: boolean }>()
  const push = (
    action: PersonalNextAction,
    meta?: { staleMinutes?: number; withinHour?: boolean }
  ) => {
    if (actions.some((existing) => existing.id === action.id)) return
    actions.push(action)
    rankingMeta.set(action.id, {
      staleMinutes: meta?.staleMinutes ?? 0,
      withinHour: meta?.withinHour ?? false,
    })
  }

  if (dailyConfig?.enabled !== false) {
    const today = insights.dailyPlan.trend.find((entry) => entry.dateKey === todayKey)
    if (today && !today.delivered) {
      push({
        id: `daily-plan:${todayKey}`,
        key: `daily_plan:${todayKey}`,
        kind: 'daily_plan',
        title: '投递今日计划',
        detail: '今天还没有每日计划，一键把今日简报和建议专注块送进统一收件箱。',
        priority: 'high',
        method: 'POST',
        endpoint: `/api/agents/${agentId}/personal/daily-plan`,
        body: {},
        target: {},
      })
    }
  }

  if (insights.patrol.deliveryPending > 0) {
    push({
      id: 'patrol:deliver-pending',
      key: `patrol_run:${insights.patrol.lastRunAt || 'pending'}`,
      kind: 'patrol_run',
      title: '重试巡检摘要投递',
      detail: `上次巡检有 ${insights.patrol.deliveryPending} 条待确认建议，但推送通道未完成投递；重试会生成最新摘要并再次推送。`,
      priority: 'high',
      method: 'POST',
      endpoint: `/api/agents/${agentId}/personal/inbox/patrol`,
      body: {},
      target: {},
    })
  }

  const policyRecommendation = insights.patrol.recommendation
  const policyRecommendationConfidence = inboxPatrolRecommendationConfidence(policyRecommendation)
  const policyEffect = insights.patrol.policyEffect
  const activeExperiment = insights.patrol.experiment?.active ?? null
  const recommendedCandidateId = activeExperiment?.evaluation.series?.recommendedCandidateId ?? ''
  const patrolCalibration = activeExperiment?.evaluation.series?.calibration
  const patrolExplorationBudget = activeExperiment?.evaluation.series?.explorationBudget
  if (activeExperiment?.evaluation.decision === 'adopt') {
    const evaluation = activeExperiment.evaluation
    push({
      id: `patrol:experiment-adopt:${activeExperiment.experiment.id}`,
      key: `patrol_experiment_adopt:${activeExperiment.experiment.id}`,
      kind: 'patrol_experiment_adopt',
      title: activeExperiment.evaluation.series
        ? '采纳巡检策略多候选实验推荐候选'
        : '采纳巡检策略 A/B 实验候选',
        detail: `候选${recommendedCandidateId ? ` ${recommendedCandidateId}` : '组'}质量分 ${evaluation.candidateQualityScore}（自动覆盖率 ${evaluation.candidateAdoptionRate}%），控制组 ${evaluation.controlQualityScore}（${evaluation.controlAdoptionRate}%），质量分提升 ${evaluation.qualityDelta} 分${activeExperiment.evaluation.series?.earlyConverged ? '，已提前收敛' : ''}${patrolCalibration ? `，已校准 ${patrolCalibration.knownFingerprints} 个历史指纹` : ''}${patrolExplorationBudget ? `，回放探索预算 ${patrolExplorationBudget.percent}%` : ''}（置信度 ${evaluation.confidence}%）。采纳后会生成新的策略版本。`,
      priority: 'high',
      method: 'POST',
      endpoint: `/api/agents/${agentId}/personal/inbox/patrol/experiment`,
      body: {
        action: 'adopt',
        experimentId: activeExperiment.experiment.id,
        ...(recommendedCandidateId ? { candidateId: recommendedCandidateId } : {}),
      },
      target: { experimentId: activeExperiment.experiment.id },
    })
  } else if (activeExperiment?.evaluation.decision === 'discard') {
    const evaluation = activeExperiment.evaluation
    const expired = evaluation.reasonCode === 'max_duration_reached'
    push({
      id: `patrol:experiment-discard:${activeExperiment.experiment.id}`,
      key: `patrol_experiment_discard:${activeExperiment.experiment.id}`,
      kind: 'patrol_experiment_discard',
      title: expired ? '到期停止巡检策略 A/B 实验' : '停止巡检策略 A/B 实验',
      detail: expired
        ? `实验已运行 ${evaluation.elapsedDays}/${evaluation.maxDurationDays} 天，达到最长运行期限；样本不足以形成显著结论，停止后继续使用当前控制策略 v${activeExperiment.experiment.controlVersion}（置信度 ${evaluation.confidence}%）。`
        : `候选组质量分 ${evaluation.candidateQualityScore}，较控制组 ${evaluation.controlQualityScore} 下降 ${Math.abs(evaluation.qualityDelta)} 分；自动覆盖率 ${evaluation.candidateAdoptionRate}%，控制组 ${evaluation.controlAdoptionRate}%（置信度 ${evaluation.confidence}%）。停止后继续使用当前策略。`,
      priority: 'medium',
      method: 'POST',
      endpoint: `/api/agents/${agentId}/personal/inbox/patrol/experiment`,
      body: { action: 'discard', experimentId: activeExperiment.experiment.id },
      target: { experimentId: activeExperiment.experiment.id },
    })
  } else if (!activeExperiment) {
    const rollbackVersion = policyEffect?.status === 'regressed'
      ? policyEffect.rollbackVersion
      : null
    if (rollbackVersion !== null && rollbackVersion !== undefined) {
      push({
        id: `patrol:rollback-policy:v${policyEffect.currentVersion}-v${rollbackVersion}`,
        key: `patrol_policy_rollback:${policyEffect.currentVersion}:${rollbackVersion}`,
        kind: 'patrol_policy_rollback',
        title: '回滚巡检自动应用策略',
        detail: `策略 v${policyEffect.currentVersion} 自动覆盖率 ${policyEffect.currentAdoptionRate}%，较 v${policyEffect.baselineVersion} 的 ${policyEffect.baselineAdoptionRate ?? 0}% 下降 ${Math.abs(policyEffect.delta ?? 0)} 个百分点；质量分 ${policyEffect.currentQualityScore}，较基线 ${policyEffect.baselineQualityScore ?? 0} 下降 ${Math.abs(policyEffect.qualityDelta ?? 0)} 分（置信度 ${policyEffect.confidence}%）。回滚后会生成新的策略版本。`,
        priority: 'high',
        method: 'PUT',
        endpoint: `/api/agents/${agentId}/personal/inbox/patrol/policy`,
        body: { rollbackFromVersion: rollbackVersion },
        target: { policyVersion: rollbackVersion },
      })
    }
    if (policyRecommendationConfidence >= 45 && rollbackVersion == null) {
      const policyPatch = buildInboxPatrolPolicyPatch(policyRecommendation)
      const changedSources = policyRecommendation.sources.filter(
        (source) => source.minPriority !== source.currentMinPriority
      )
      const sourceSignature = changedSources
        .map((source) => `${source.source}:${source.minPriority}`)
        .join(',')
      const policySignature = [
        policyRecommendation.currentMinPriority,
        policyPatch.minPriority,
        policyRecommendation.archive.currentMinPriority,
        policyPatch.archiveMinPriority,
        policyRecommendation.task.currentMinPriority,
        policyPatch.taskMinPriority,
        sourceSignature,
      ].join(':')
      push({
        id: `patrol:adopt-policy:${policySignature}`,
        key: `patrol_policy:${policySignature}`,
        kind: 'patrol_policy',
        title: '采纳巡检自动应用完整策略',
        detail: `数据画像建议把全局门槛调整为${PATROL_PRIORITY_LABELS[policyPatch.minPriority]}、归档调整为${PATROL_PRIORITY_LABELS[policyPatch.archiveMinPriority]}、转任务调整为${PATROL_PRIORITY_LABELS[policyPatch.taskMinPriority]}${changedSources.length > 0 ? `，并细化 ${changedSources.length} 个来源门槛` : ''}（置信度 ${policyRecommendationConfidence}%）。`,
        priority: 'medium',
        method: 'PUT',
        endpoint: `/api/agents/${agentId}/personal/inbox/patrol/policy`,
        body: {
          ...policyPatch,
          reasonCode: policyRecommendation.reasonCode,
          confidence: policyRecommendationConfidence,
        },
        target: {},
      })
      if (
        policyRecommendation.reasonCode !== 'policy_disabled'
        && policyRecommendationConfidence >= 55
      ) {
        const experimentSignature = `${policySignature}:v${policyEffect?.currentVersion ?? insights.patrol.policyVersion}`
        push({
          id: `patrol:start-experiment:${experimentSignature}`,
          key: `patrol_experiment_start:${experimentSignature}`,
          kind: 'patrol_experiment_start',
          title: '启动巡检策略多候选实验',
          detail: `控制组继续运行 v${policyEffect?.currentVersion ?? insights.patrol.policyVersion}，候选组从完整推荐、阈值优先与全局简化变体中自动去重生成 2–4 个候选；按实验 ID 与日期稳定分流，并用 MoonBit 上下文 bandit 序列化分配、在收益阈值满足时提前收敛，最长运行 ${INBOX_PATROL_EXPERIMENT_DEFAULT_MAX_DURATION_DAYS} 天；回放探索预算 ${insights.explorationBudget?.percent ?? 100}%（置信度 ${policyRecommendationConfidence}%）。`,
          priority: 'medium',
          method: 'POST',
          endpoint: `/api/agents/${agentId}/personal/inbox/patrol/experiment`,
          body: {
            action: 'start',
            mode: 'series',
            policyPatch,
            reasonCode: policyRecommendation.reasonCode,
            confidence: policyRecommendationConfidence,
          },
          target: {},
        })
      }
    }
  }

  if (pendingCandidate) {
    push({
      id: `candidate-accept:${pendingCandidate.id}`,
      key: `candidate_accept:${pendingCandidate.id}`,
      kind: 'candidate_accept',
      title: '接受待确认的 RSI 评测样本',
      detail: `把「${pendingCandidate.category}」候选送入评测集并尝试推进进化飞轮：${pendingCandidate.inputSummary.slice(0, 100)}`,
      priority: 'medium',
      method: 'POST',
      endpoint: `/api/agents/${agentId}/personal/insights/candidates/${pendingCandidate.id}`,
      body: { action: 'accept' },
      target: { candidateId: pendingCandidate.id },
    })
  }

  if (dailyConfig && insights.weekly.riskLevel === 'risk') {
    const next = lowerDensityConfig(dailyConfig)
    if (next.density !== dailyConfig.density || next.focusMinutes !== dailyConfig.focusMinutes) {
      push({
        id: `daily-plan-density:${todayKey}`,
        key: `daily_plan_density:${todayKey}`,
        kind: 'daily_plan_density',
        title: '降低每日计划密度',
        detail: `${insights.weekly.message || '本周计划完成率偏低'}。将密度从 ${dailyConfig.density} 调整为 ${next.density}，专注时长调整为 ${next.focusMinutes} 分钟。`,
        priority: 'high',
        method: 'PUT',
        endpoint: `/api/agents/${agentId}/personal/daily-plan/prefs`,
        body: { ...dailyConfig, ...next },
        target: {},
      })
    }
  }

  if (dailyConfig) {
    const hasDensityAction = actions.some((action) => action.kind === 'daily_plan_density')
    const densityReplay = insights.preferenceReplay?.replays.find(
      (entry) => entry.kind === 'density'
    ) ?? null
    const focusReplay = insights.preferenceReplay?.replays.find(
      (entry) => entry.kind === 'focus'
    ) ?? null
    const preferenceSignals = (insights.preferenceMemory?.signals ?? []).filter((signal) => (
      (signal.kind === 'plan_density' || signal.kind === 'plan_focus')
      && signal.status === 'positive'
      && signal.confidence >= 60
    ))
    const densitySignal = hasDensityAction || densityReplay?.recommendation === 'hold'
      ? undefined
      : preferenceSignals.find((signal) => (
          signal.suggestion?.density && signal.suggestion.density !== dailyConfig.density
        ))
    const focusSignal = focusReplay?.recommendation === 'hold'
      ? undefined
      : preferenceSignals.find((signal) => (
          typeof signal.suggestion?.focusMinutes === 'number'
          && signal.suggestion.focusMinutes !== dailyConfig.focusMinutes
        ))
    if (densitySignal || focusSignal) {
      const usedSignals = [densitySignal, focusSignal]
        .filter((signal): signal is NonNullable<typeof signal> => Boolean(signal))
      const replayEntries = [densitySignal ? densityReplay : null, focusSignal ? focusReplay : null]
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
      const replayNote = replayEntries
        .filter((entry) => entry.verdict !== 'insufficient')
        .map((entry) => `离线回放：${entry.statement}。`)
        .join('')
      const nextDensity = densitySignal?.suggestion?.density ?? dailyConfig.density
      const nextFocusMinutes = focusSignal?.suggestion?.focusMinutes ?? dailyConfig.focusMinutes
      const minConfidence = Math.min(...usedSignals.map((signal) => signal.confidence))
      const changes: string[] = []
      if (densitySignal) changes.push(`密度 ${dailyConfig.density} → ${nextDensity}`)
      if (focusSignal) changes.push(`专注 ${dailyConfig.focusMinutes} → ${nextFocusMinutes} 分钟`)
      push({
        id: `daily-plan-preference:${nextDensity}:${nextFocusMinutes}`,
        key: `daily_plan_preference:${nextDensity}:${nextFocusMinutes}`,
        kind: 'daily_plan_preference',
        title: '按偏好证据调整每日计划',
        detail: `依据 ${usedSignals.length} 条偏好信号（最低置信度 ${minConfidence}%）：${usedSignals.map((signal) => signal.statement).join('；')}。${replayNote}调整：${changes.join('，')}。`,
        priority: 'medium',
        method: 'PUT',
        endpoint: `/api/agents/${agentId}/personal/daily-plan/prefs`,
        body: {
          ...dailyConfig,
          density: nextDensity,
          focusMinutes: nextFocusMinutes,
          preferenceSignalIds: usedSignals.map((signal) => signal.id),
          planConfidence: minConfidence,
          replay: replayEntries.map((entry) => ({
            kind: entry.kind,
            verdict: entry.verdict,
            recommendation: entry.recommendation,
            uplift: entry.uplift,
            lowerBound: entry.lowerBound,
            upperBound: entry.upperBound,
            judgedDays: entry.judgedDays,
            confidence: entry.confidence,
          })),
        },
        target: {},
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
        key: `goal_retry:${goal.id}:${failed.id}`,
        kind: 'goal_retry',
        title: '重试失败的步骤',
        detail: `目标「${goal.title}」的步骤「${failed.title}」验收失败，重试会保留已完成步骤并重新执行该步骤。`,
        priority,
        method: 'POST',
        endpoint: `/api/agents/${agentId}/personal/goals/${goal.id}/retry`,
        body: { stepId: failed.id },
        target: { goalId: goal.id, stepId: failed.id },
      })
      continue
    }
    if (goal.status === 'waiting_user') {
      push({
        id: `goal-confirm:${goal.id}`,
        key: `goal_confirm:${goal.id}`,
        kind: 'goal_confirm',
        title: '确认并开始执行目标',
        detail: `目标「${goal.title}」在等待你的确认，确认后切换到自动推进模式。`,
        priority,
        method: 'PATCH',
        endpoint: `/api/agents/${agentId}/personal/goals/${goal.id}`,
        body: { status: 'active' },
        target: { goalId: goal.id },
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
      const goalReplay = insights.goalReplay?.replays.find(
        (entry) => entry.goalId === goal.id
      ) ?? null
      if (goalReplay?.suppressed) continue
      const overdueMinutes = Math.max(
        0,
        Math.floor((now.getTime() - new Date(goal.nextReviewAt).getTime()) / 60_000)
      )
      push({
        id: `goal-advance:${goal.id}:${nextStep.id}`,
        key: `goal_advance:${goal.id}:${nextStep.id}`,
        kind: 'goal_advance',
        title: '推进下一个目标步骤',
        detail: `目标「${goal.title}」下一步是「${nextStep.title}」。${goalReplay ? `离线回放：${goalReplay.statement}。` : ''}`,
        priority,
        method: 'POST',
        endpoint: `/api/agents/${agentId}/personal/goals/${goal.id}/advance`,
        body: {},
        target: { goalId: goal.id, stepId: nextStep.id },
      }, { staleMinutes: overdueMinutes })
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
      const withinHour = new Date(candidate.startAt).getTime() - now.getTime() <= 3_600_000
      push({
        id: `schedule:${candidate.goalId}:${candidate.stepId}:${candidate.startAt}`,
        key: `schedule_accept:${candidate.goalId}:${candidate.stepId}`,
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
        target: { goalId: candidate.goalId, stepId: candidate.stepId },
      }, { withinHour })
    }
  }

  if (urgentItem) {
    push({
      id: `inbox-convert:${urgentItem.id}`,
      key: `inbox_convert:${urgentItem.id}`,
      kind: 'inbox_convert',
      title: '把高优先级事件转为任务',
      detail: `收件箱事件「${urgentItem.title.slice(0, 80)}」优先级为 ${urgentItem.priority}，转为任务后进入执行队列。`,
      priority: urgentItem.priority === 'urgent' ? 'urgent' : 'high',
      method: 'POST',
      endpoint: `/api/agents/${agentId}/personal/inbox/${urgentItem.id}/convert`,
      body: {},
      target: { itemId: urgentItem.id },
    })
  }

  let visibleActions = actions
  let snoozed = 0
  if (ownerId && actions.length > 0) {
    const states = await listActiveActionStates(ownerId, agentId, now).catch(() => [])
    if (states.length > 0) {
      const snoozedKeys = new Set(states.map((state) => state.key))
      visibleActions = actions.filter((action) => !snoozedKeys.has(action.key))
      snoozed = actions.length - visibleActions.length
    }
  }

  const actionById = new Map(visibleActions.map((action) => [action.id, action]))
  const rankedIds = rankPersonalActionsWithMoonBit(visibleActions.map((action) => {
    const meta = rankingMeta.get(action.id)
    return {
      id: action.id,
      priority: action.priority,
      staleMinutes: meta?.staleMinutes ?? 0,
      withinHour: meta?.withinHour ?? false,
    }
  }))
  const rankedActions = rankedIds
    .map((id) => actionById.get(id))
    .filter((action): action is PersonalNextAction => Boolean(action))

  return {
    agentId,
    generatedAt: now.toISOString(),
    snoozed,
    actions: rankedActions.slice(0, MAX_ACTIONS),
  }
}

function executionFailure(message: string): PersonalActionExecutionResult {
  return { ok: false, reason: 'failed', message }
}

/**
 * 服务端重新推导建议并执行其中一条，客户端只提交 actionId。
 * 已延后、已失效或不属于当前智能体的建议不会被执行。
 */
export async function executePersonalAction(
  agentId: string,
  actionId: string,
  options: { now?: Date } = {}
): Promise<PersonalActionExecutionResult> {
  const now = options.now ?? new Date()
  const plan = await buildPersonalActions(agentId, { now })
  const action = plan.actions.find((item) => item.id === actionId)
  if (!action) {
    return { ok: false, reason: 'not_available', message: '该建议已失效或处于延后状态' }
  }

  if (action.kind === 'daily_plan') {
    const delivery = await pushDailyPlanForAgent(agentId, now, true)
    if (!delivery.delivered) {
      return executionFailure(`投递未完成：${delivery.reason || 'unknown'}`)
    }
    return { ok: true, actionId, kind: action.kind, result: { delivered: true } }
  }

  if (action.kind === 'patrol_run') {
    const digest = await runInboxPatrolForAgent(agentId, { now })
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: {
        dateKey: digest.dateKey,
        scanned: digest.scanned,
        triaged: digest.triaged,
        pendingConfirm: digest.pendingConfirm.length,
        pushed: digest.pushed,
      },
    }
  }

  if (action.kind === 'patrol_policy_rollback') {
    const version = Number(action.target.policyVersion ?? action.body.rollbackFromVersion)
    if (!Number.isFinite(version) || version < 1) {
      return executionFailure('缺少可回滚的巡检策略版本')
    }
    const policy = await rollbackInboxPatrolPolicy(agentId, Math.floor(version))
    if (!policy) return executionFailure('巡检策略版本不存在或已过期')
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: {
        policyVersion: policy.version,
        rolledBackFromVersion: Math.floor(version),
        enabled: policy.enabled,
        minPriority: policy.minPriority,
      },
    }
  }

  if (action.kind === 'patrol_policy') {
    const recommendedPriority = action.body.minPriority
    const recommendedArchive = action.body.autoArchive
    const recommendedTask = action.body.autoTask
    const recommendedArchivePriority = action.body.archiveMinPriority
    const recommendedTaskPriority = action.body.taskMinPriority
    const recommendedSourcePriorities = action.body.sourceMinPriority
    if (
      typeof recommendedPriority !== 'string'
      || typeof recommendedArchive !== 'boolean'
      || typeof recommendedTask !== 'boolean'
      || typeof recommendedArchivePriority !== 'string'
      || typeof recommendedTaskPriority !== 'string'
      || !recommendedSourcePriorities
      || typeof recommendedSourcePriorities !== 'object'
      || Array.isArray(recommendedSourcePriorities)
    ) {
      return executionFailure('缺少巡检策略阈值')
    }
    const currentPolicy = await getInboxPatrolPolicy(agentId)
    const savedPolicy = await saveInboxPatrolPolicy(agentId, {
      ...currentPolicy,
      minPriority: recommendedPriority as InboxPatrolPriority,
      autoArchive: recommendedArchive,
      autoTask: recommendedTask,
      archiveMinPriority: recommendedArchivePriority as InboxPatrolPriority,
      taskMinPriority: recommendedTaskPriority as InboxPatrolPriority,
      sourceMinPriority: recommendedSourcePriorities as Record<string, InboxPatrolPriority>,
    }, {
      actor: 'personal_action',
      recommendationReasonCode: action.body.reasonCode as string | undefined,
      recommendationConfidence: action.body.confidence as number | undefined,
    })
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: {
        enabled: savedPolicy.enabled,
        minPriority: savedPolicy.minPriority,
        autoArchive: savedPolicy.autoArchive,
        autoTask: savedPolicy.autoTask,
        archiveMinPriority: savedPolicy.archiveMinPriority,
        taskMinPriority: savedPolicy.taskMinPriority,
        sourceMinPriority: savedPolicy.sourceMinPriority,
      },
    }
  }

  if (action.kind === 'patrol_experiment_start') {
    const rawPatch = action.body.policyPatch
    if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) {
      return executionFailure('缺少巡检策略实验候选阈值')
    }
    const currentPolicy = await getInboxPatrolPolicy(agentId)
    const patch = rawPatch as InboxPatrolPolicyPatch
    const candidatePatches = action.body.mode === 'series'
      ? buildInboxPatrolExperimentCandidatePatches(currentPolicy, patch)
      : []
    const started = candidatePatches.length >= 2
      ? await startInboxPatrolExperimentSeries(
          agentId,
          candidatePatches.map((candidatePatch) => (
            buildInboxPatrolPolicyCandidate(currentPolicy, candidatePatch)
          )),
          { now }
        )
      : await startInboxPatrolExperiment(
          agentId,
          buildInboxPatrolPolicyCandidate(currentPolicy, patch),
          { now }
        )
    if (!started.ok) {
      const messages: Record<typeof started.reason, string> = {
        owner_unavailable: '无法解析智能体所有者',
        policy_disabled: '请先开启巡检自动应用策略再启动实验',
        candidate_unchanged: '候选阈值与当前策略一致，无需实验',
        candidate_duplicate: '候选策略存在重复，无法启动多候选实验',
        candidate_count_invalid: '多候选实验需要 2–4 个不同候选',
        experiment_already_running: '当前已有运行中的巡检策略实验',
      }
      return executionFailure(messages[started.reason])
    }
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: {
        experimentId: started.experiment.id,
        status: started.experiment.status,
        controlVersion: started.experiment.controlVersion,
        maxDurationDays: started.experiment.maxDurationDays,
        candidatePolicy: started.experiment.candidatePolicy,
        ...(started.experiment.candidates
          ? { candidateCount: started.experiment.candidates.length }
          : {}),
        ...(started.experiment.explorationBudget
          ? { explorationBudget: started.experiment.explorationBudget }
          : {}),
      },
    }
  }

  if (action.kind === 'patrol_experiment_adopt') {
    const experimentId = action.target.experimentId
    if (!experimentId) return executionFailure('缺少巡检策略实验标识')
    const insights = await buildPersonalInsights(agentId, { now, windowDays: 14 })
    const active = insights.patrol.experiment?.active
    if (!active || active.experiment.id !== experimentId) {
      return executionFailure('巡检策略实验已结束或不存在')
    }
    if (active.evaluation.decision !== 'adopt') {
      return executionFailure('实验尚未达到采纳条件')
    }
    const candidateId = active.evaluation.series?.recommendedCandidateId
    const adopted = await adoptInboxPatrolExperiment(agentId, experimentId, {
      reasonCode: active.evaluation.reasonCode,
      confidence: active.evaluation.confidence,
      ...(candidateId ? { candidateId } : {}),
      now,
      evaluation: active.evaluation,
    })
    if (!adopted.ok) return executionFailure('巡检策略实验无法采纳')
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: {
        experimentId,
        policyVersion: adopted.policy?.version ?? null,
        adoptedVersion: adopted.experiment.adoptedVersion ?? null,
        qualityDelta: active.evaluation.qualityDelta,
        adoptionDelta: active.evaluation.adoptionDelta,
        ...(candidateId ? { candidateId } : {}),
      },
    }
  }

  if (action.kind === 'patrol_experiment_discard') {
    const experimentId = action.target.experimentId
    if (!experimentId) return executionFailure('缺少巡检策略实验标识')
    const insights = await buildPersonalInsights(agentId, { now, windowDays: 14 })
    const active = insights.patrol.experiment?.active
    if (!active || active.experiment.id !== experimentId) {
      return executionFailure('巡检策略实验已结束或不存在')
    }
    if (active.evaluation.decision !== 'discard') {
      return executionFailure('A/B 实验尚未达到停止条件')
    }
    const discarded = await discardInboxPatrolExperiment(agentId, experimentId, {
      reasonCode: active.evaluation.reasonCode,
      confidence: active.evaluation.confidence,
      now,
      evaluation: active.evaluation,
    })
    if (!discarded.ok) return executionFailure('巡检策略实验无法停止')
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: {
        experimentId,
        status: discarded.experiment.status,
        controlVersion: discarded.experiment.controlVersion,
      },
    }
  }

  if (action.kind === 'candidate_accept') {
    const candidateId = action.target.candidateId
    if (!candidateId) return executionFailure('缺少评测候选标识')
    const reviewed = await reviewPersonalCandidate({
      agentId,
      candidateId,
      action: 'accept',
      actor: 'personal-action',
    })
    if (!reviewed.ok) return executionFailure('候选不存在或已处理')
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: {
        candidateId,
        evaluationCaseId: reviewed.evaluationCaseId,
        datasetVersion: reviewed.datasetVersion,
        advanced: reviewed.advanced === true,
      },
    }
  }

  if (action.kind === 'daily_plan_density') {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { createdBy: true },
    })
    if (!agent?.createdBy) return executionFailure('找不到智能体所有者')
    const current = await loadDailyPlanConfig(agent.createdBy)
    const saved = await saveDailyPlanConfig(agent.createdBy, {
      ...current,
      ...lowerDensityConfig(current),
    })
    return { ok: true, actionId, kind: action.kind, result: { config: saved } }
  }

  if (action.kind === 'daily_plan_preference') {
    const agent = await db.agent.findUnique({
      where: { id: agentId },
      select: { createdBy: true },
    })
    if (!agent?.createdBy) return executionFailure('找不到智能体所有者')
    const current = await loadDailyPlanConfig(agent.createdBy)
    const rawDensity = action.body.density
    const density = typeof rawDensity === 'string'
      && DENSITY_LADDER.includes(rawDensity as DailyPlanDensity)
      ? rawDensity as DailyPlanDensity
      : current.density
    const rawFocus = action.body.focusMinutes
    const focusMinutes = typeof rawFocus === 'number' && Number.isFinite(rawFocus)
      ? Math.min(180, Math.max(10, Math.round(rawFocus)))
      : current.focusMinutes
    if (density === current.density && focusMinutes === current.focusMinutes) {
      return executionFailure('偏好调整与当前设置一致')
    }
    const saved = await saveDailyPlanConfig(agent.createdBy, { ...current, density, focusMinutes })
    const signalIds = Array.isArray(action.body.preferenceSignalIds)
      ? action.body.preferenceSignalIds.filter((value): value is string => typeof value === 'string')
      : []
    const planConfidence = typeof action.body.planConfidence === 'number'
      && Number.isFinite(action.body.planConfidence)
      ? Math.round(action.body.planConfidence)
      : null
    await recordPersonalOutcome({
      agentId,
      source: 'preference_plan_applied',
      sourceId: `${agentId}:${localDateKey(now)}:${current.density}:${current.focusMinutes}->${saved.density}:${saved.focusMinutes}`,
      inputSummary: `按偏好证据调整每日计划 ${localDateKey(now)}：${current.density} ${current.focusMinutes} 分钟 → ${saved.density} ${saved.focusMinutes} 分钟（信号 ${signalIds.join(',') || 'none'}）`,
      category: 'personal_preference_memory',
      outcome: {
        dateKey: localDateKey(now),
        from: { density: current.density, focusMinutes: current.focusMinutes },
        to: { density: saved.density, focusMinutes: saved.focusMinutes },
        signalIds,
        planConfidence,
        replay: Array.isArray(action.body.replay) ? action.body.replay : [],
      },
    }).catch(() => {})
    return { ok: true, actionId, kind: action.kind, result: { config: saved } }
  }

  if (action.kind === 'goal_retry') {
    const goalId = action.target.goalId
    if (!goalId) return executionFailure('缺少目标标识')
    const retried = await retryPersonalGoal(goalId, action.target.stepId)
    if (!retried) return executionFailure('没有可重试的失败步骤')
    return { ok: true, actionId, kind: action.kind, result: { goalId, status: retried.status } }
  }

  if (action.kind === 'goal_confirm') {
    const goalId = action.target.goalId
    if (!goalId) return executionFailure('缺少目标标识')
    const goal = await updatePersonalGoalStatus(agentId, goalId, 'active')
    if (!goal) return executionFailure('目标不存在或当前状态不允许此操作')
    return { ok: true, actionId, kind: action.kind, result: { goalId, status: goal.status } }
  }

  if (action.kind === 'goal_advance') {
    const goalId = action.target.goalId
    if (!goalId) return executionFailure('缺少目标标识')
    const outcome = await advancePersonalGoal(goalId, now)
    if (outcome.status === 'skipped' || outcome.status === 'not_found') {
      return executionFailure(
        outcome.status === 'skipped' ? '目标未到期、已暂停或正在推进' : '目标不存在'
      )
    }
    return { ok: true, actionId, kind: action.kind, result: { goalId, status: outcome.status } }
  }

  if (action.kind === 'schedule_accept') {
    const { goalId, stepId, startAt, endAt } = action.body
    if (
      typeof goalId !== 'string'
      || typeof stepId !== 'string'
      || typeof startAt !== 'string'
      || typeof endAt !== 'string'
    ) {
      return executionFailure('缺少时间块信息')
    }
    const accepted = await acceptScheduleBlock(agentId, { goalId, stepId, startAt, endAt })
    if (!accepted.ok) {
      const messages: Record<string, string> = {
        invalid: '时间块范围无效或已过期',
        past: '时间块范围无效或已过期',
        not_found: '目标或步骤不存在',
        closed: '步骤已完成，无法再接受',
        calendar_conflict: '该时段已被日历事件占用',
      }
      return executionFailure(messages[accepted.reason] || '接受时间块失败')
    }
    return {
      ok: true,
      actionId,
      kind: action.kind,
      result: { taskId: accepted.task.id, reused: accepted.reused },
    }
  }

  const itemId = action.target.itemId
  if (!itemId) return executionFailure('缺少收件箱事件标识')
  const converted = await convertInboxItemToTask(agentId, itemId)
  if (!converted) return executionFailure('事件不存在')
  return {
    ok: true,
    actionId,
    kind: action.kind,
    result: { taskId: converted.task.id, reused: converted.reused },
  }
}
