import { db } from '@/lib/db'
import { recordPersonalOutcome } from '@/lib/personal-flywheel'
import {
  isoWeekNumber,
  LOW_FREQUENCY_PATTERN,
  resolveReviewDeliveryPolicy,
  type ReviewDeliveryPolicy,
} from '@/lib/personal-review-policy'
import { dispatchPersonalPush } from '@/lib/personal-push'
import { isQuietHours, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'
import {
  buildPersonalReminderReplay,
  resolveReminderCadenceGate,
} from '@/lib/personal-reminder-replay'

export {
  isoWeekNumber,
  LOW_FREQUENCY_PATTERN,
  resolveReviewDeliveryPolicy,
  type ReviewDeliveryPolicy,
}

export interface PersonalReview {
  agentId: string
  generatedAt: string
  windowDays: number
  rangeStart: string
  rangeEnd: string
  metrics: {
    completedGoals: number
    activeGoals: number
    completedTasks: number
    failedTasks: number
    positiveFeedback: number
    negativeFeedback: number
    corrections: number
    pendingApprovals: number
  }
  highlights: string[]
  risks: string[]
  nextWeekFocus: string[]
  recentFeedback: Array<{
    reviewDateKey: string
    helpfull: boolean
    note: string
  }>
}

const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
}

function resolveDeliveryPriority(riskCount: number, policy: ReviewDeliveryPolicy): 'high' | 'medium' | 'low' {
  if (riskCount > 0) return policy.priority === 'low' ? 'medium' : 'high'
  return policy.priority
}

export async function buildPersonalReview(
  agentId: string,
  options: { now?: Date; days?: number } = {}
): Promise<PersonalReview> {
  const now = options.now ?? new Date()
  const windowDays = Math.min(30, Math.max(1, Math.floor(options.days ?? 7)))
  const start = new Date(now.getTime() - windowDays * 86_400_000)

  const [goals, tasks, traces, pendingApprovals, feedback] = await Promise.all([
    db.personalGoal.findMany({
      where: { agentId },
      orderBy: [{ updatedAt: 'desc' }],
      include: {
        steps: {
          orderBy: { position: 'asc' },
          select: { id: true, title: true, status: true },
        },
      },
      take: 100,
    }),
    db.task.findMany({
      where: { agentId, updatedAt: { gte: start } },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, title: true, status: true, priority: true, updatedAt: true },
      take: 200,
    }),
    db.executionTrace.findMany({
      where: { agentId, createdAt: { gte: start } },
      select: { feedback: true, correctionText: true, category: true },
      take: 200,
    }),
    db.approvalSnapshot.count({
      where: { agentId, status: 'pending', expiresAt: { gt: now } },
    }),
    db.personalReviewFeedback.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      select: { reviewDateKey: true, helpfull: true, note: true },
      take: 3,
    }),
  ])

  const completedGoals = goals.filter((goal) => goal.status === 'completed' && goal.updatedAt >= start)
  const activeGoals = goals.filter((goal) => ['active', 'waiting_user', 'paused'].includes(goal.status))
  const completedTasks = tasks.filter((task) => task.status === 'completed')
  const failedTasks = tasks.filter((task) => task.status === 'failed')
  const positiveFeedback = traces.filter((trace) => trace.feedback === 'positive').length
  const negativeFeedback = traces.filter((trace) => trace.feedback === 'negative').length
  const corrections = traces.filter((trace) => trace.feedback === 'corrected').length

  const highlights: string[] = []
  if (completedGoals.length > 0) highlights.push(`完成 ${completedGoals.length} 个长期目标`)
  if (completedTasks.length > 0) highlights.push(`闭环 ${completedTasks.length} 个任务`)
  if (positiveFeedback > 0) highlights.push(`收到 ${positiveFeedback} 条正向反馈`)
  if (highlights.length === 0) highlights.push('本周尚未形成可量化成果，下周优先把一个目标推进到可验证里程碑')

  const risks: string[] = []
  if (failedTasks.length > 0) risks.push(`${failedTasks.length} 个任务执行失败，需要复盘阻塞原因`)
  if (pendingApprovals > 0) risks.push(`${pendingApprovals} 个高风险操作仍在等待确认`)
  const overdueGoals = activeGoals.filter((goal) => goal.deadline && goal.deadline < now)
  if (overdueGoals.length > 0) risks.push(`${overdueGoals.length} 个长期目标已超过截止时间`)
  const failedGoalSteps = activeGoals.flatMap((goal) => goal.steps
    .filter((step) => step.status === 'failed')
    .map((step) => ({ goal, step })))
  if (failedGoalSteps.length > 0) risks.push(`${failedGoalSteps.length} 个目标步骤失败，等待重试或调整方案`)
  if (negativeFeedback > 0 || corrections > 0) {
    risks.push(`出现 ${negativeFeedback} 条负反馈和 ${corrections} 条纠正，需要更新工作方式`)
  }

  let nextWeekFocus: string[] = []
  if (failedGoalSteps.length > 0) {
    nextWeekFocus.push(`优先重试“${failedGoalSteps[0].goal.title}”中的“${failedGoalSteps[0].step.title}”`)
  }
  if (overdueGoals.length > 0) {
    nextWeekFocus.push(`重新评估逾期目标“${overdueGoals[0].title}”的截止时间或执行范围`)
  }
  const rankedActiveGoals = [...activeGoals].sort((left, right) =>
    (PRIORITY_RANK[right.priority] || 0) - (PRIORITY_RANK[left.priority] || 0)
    || right.updatedAt.getTime() - left.updatedAt.getTime()
  )
  if (rankedActiveGoals.length > 0) {
    nextWeekFocus.push(`继续推进“${rankedActiveGoals[0].title}”的下一步可验证结果`)
  }
  if (corrections > 0 || negativeFeedback > 0) {
    nextWeekFocus.push('把本周纠正沉淀为偏好或检查项，减少同类问题重复出现')
  }
  if (nextWeekFocus.length === 0) {
    nextWeekFocus.push('安排一项重要但不紧急的长期目标，并设定本周可验证结果')
  }
  const latestFeedback = feedback[0]
  if (latestFeedback?.note) {
    nextWeekFocus.push(`参考上次反馈：${latestFeedback.note.slice(0, 200)}`)
  } else if (latestFeedback && !latestFeedback.helpfull) {
    nextWeekFocus = nextWeekFocus.slice(0, 2)
    nextWeekFocus.push('上次复盘帮助有限，本周只保留最高优先级重点')
  }

  return {
    agentId,
    generatedAt: now.toISOString(),
    windowDays,
    rangeStart: start.toISOString(),
    rangeEnd: now.toISOString(),
    metrics: {
      completedGoals: completedGoals.length,
      activeGoals: activeGoals.length,
      completedTasks: completedTasks.length,
      failedTasks: failedTasks.length,
      positiveFeedback,
      negativeFeedback,
      corrections,
      pendingApprovals,
    },
    highlights,
    risks,
    nextWeekFocus: nextWeekFocus.slice(0, 5),
    recentFeedback: feedback,
  }
}

export async function submitReviewFeedback(
  agentId: string,
  reviewDateKey: string,
  helpfull: boolean,
  note = ''
) {
  const key = reviewDateKey.trim().slice(0, 10)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) throw new Error('reviewDateKey 格式应为 YYYY-MM-DD')
  const content = note.trim().slice(0, 1000)
  const feedback = await db.personalReviewFeedback.upsert({
    where: { agentId_reviewDateKey: { agentId, reviewDateKey: key } },
    create: { agentId, reviewDateKey: key, helpfull, note: content },
    update: { helpfull, note: content },
  })
  if (!helpfull) {
    await recordPersonalOutcome({
      agentId,
      source: 'review_negative',
      sourceId: `${agentId}:${key}`,
      inputSummary: `周复盘 ${key} 反馈不太有用${content ? `：${content}` : ''}`,
      category: 'personal_review',
      outcome: {
        reviewDateKey: key,
        helpfull,
        note: content,
      },
    }).catch(() => {})
  }
  return feedback
}

/**
 * 每周一 08:00 把周复盘投递到每位 Personal Agent 的收件箱。
 * 以日期生成 externalId，调度器每分钟重入也不会重复投递。
 */
export async function pushWeeklyReviews(now = new Date()): Promise<number> {
  if (now.getDay() !== 1 || now.getHours() < 8) return 0
  const agents = await db.agent.findMany({
    where: { type: 'personal', status: 'active' },
    select: { id: true },
  })
  const endOfDay = new Date(now)
  endOfDay.setHours(23, 59, 0, 0)
  const dateKey = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
  ].join('-')
  let delivered = 0
  for (const agent of agents) {
    try {
      const quietHours = await resolveAgentQuietHours(agent.id)
      if (isQuietHours(now, quietHours)) continue
      const recentFeedback = await db.personalReviewFeedback.findMany({
        where: { agentId: agent.id },
        orderBy: { createdAt: 'desc' },
        select: { reviewDateKey: true, helpfull: true, note: true },
        take: 5,
      })
      const policy = resolveReviewDeliveryPolicy(recentFeedback)
      const reminderReplay = await buildPersonalReminderReplay(agent.id, { now }).catch(() => null)
      const { decision: cadenceGate, policy: gatedPolicy } = resolveReminderCadenceGate({
        policy,
        replay: reminderReplay,
        lowFrequencyNote: LOW_FREQUENCY_PATTERN.test(recentFeedback[0]?.note || ''),
      })
      if (gatedPolicy.cadenceWeeks > 1 && isoWeekNumber(now) % gatedPolicy.cadenceWeeks !== 0) {
        continue
      }
      const review = await buildPersonalReview(agent.id, { now, days: 7 })
      const priority = resolveDeliveryPriority(review.risks.length, gatedPolicy)
      const summary = [
        review.highlights[0],
        review.risks[0],
        review.nextWeekFocus[0] ? `下周重点：${review.nextWeekFocus[0]}` : '',
        gatedPolicy.cadenceWeeks > 1 || cadenceGate.gate !== 'allow'
          ? `投递策略：${gatedPolicy.reason}`
          : '',
      ].filter(Boolean).join('；')
      await db.personalInboxItem.upsert({
        where: {
          agentId_source_externalId: {
            agentId: agent.id,
            source: 'manual',
            externalId: `weekly-review:${dateKey}`,
          },
        },
        create: {
          agentId: agent.id,
          source: 'manual',
          externalId: `weekly-review:${dateKey}`,
          kind: 'task',
          title: `本周复盘 · ${dateKey}`,
          summary,
          content: JSON.stringify(review),
          status: 'unread',
          priority,
          dueAt: endOfDay,
          metadata: JSON.stringify({
            type: 'weekly_review',
            windowDays: review.windowDays,
            cadenceWeeks: gatedPolicy.cadenceWeeks,
            requestedCadenceWeeks: policy.cadenceWeeks,
            policyReason: gatedPolicy.reason,
            ...(cadenceGate.gate !== 'allow' || cadenceGate.reasonCode === 'replay_support'
              ? {
                  cadenceGate: {
                    gate: cadenceGate.gate,
                    reasonCode: cadenceGate.reasonCode,
                    confidence: cadenceGate.confidence,
                  },
                }
              : {}),
            ...(reminderReplay?.replays[0]
              ? {
                  reminderReplay: {
                    verdict: reminderReplay.replays[0].verdict,
                    uplift: reminderReplay.replays[0].uplift,
                    judgedDays: reminderReplay.replays[0].judgedDays,
                  },
                }
              : {}),
          }),
        },
        update: {
          title: `本周复盘 · ${dateKey}`,
          summary,
          content: JSON.stringify(review),
          dueAt: endOfDay,
          priority,
        },
      })
      void dispatchPersonalPush(agent.id, 'weekly_review', dateKey, {
        dateKey,
        title: `本周复盘 · ${dateKey}`,
        summary,
        priority,
        highlights: review.highlights.slice(0, 5),
        risks: review.risks.slice(0, 5),
        nextWeekFocus: review.nextWeekFocus.slice(0, 5),
      }, now).catch(() => {})
      delivered++
    } catch {
      // 单个智能体失败不影响其他智能体
    }
  }
  return delivered
}
