// ====================================================
// 定时任务调度器
// 单例运行于服务端，每 60 秒检查到期任务并执行
// 支持 cron / interval / daily / weekly 四种调度类型
// ====================================================

import { db } from '@/lib/db'
import { hermesChat } from '@/lib/hermes'
import { fetchAihotItems } from '@/lib/llm'
import { createKnowledge } from '@/lib/knowledge'
import { createNamedLogger } from '@/lib/logger'
import { findDueIntentions, fireIntention, expireStaleIntentions } from '@/lib/prospective-memory'
import { checkUsageQuotaForUser } from '@/lib/usage-quota'

const logger = createNamedLogger('scheduler')

export type ScheduleType = 'none' | 'cron' | 'interval' | 'daily' | 'weekly'

// ----------------------------------------------------
// cron 表达式解析（简单实现，支持 5 段：分 时 日 月 周）
// 每段支持：* / 数字 / a-b / */n / a,b,c
// ----------------------------------------------------

const CRON_FIELDS: Array<{ name: string; min: number; max: number }> = [
  { name: 'minute', min: 0, max: 59 },
  { name: 'hour', min: 0, max: 23 },
  { name: 'day-of-month', min: 1, max: 31 },
  { name: 'month', min: 1, max: 12 },
  { name: 'day-of-week', min: 0, max: 6 }, // 0=周日
]

// 解析单段 cron 表达式为该字段可匹配的数值集合
function parseCronField(field: string, min: number, max: number): Set<number> {
  const result = new Set<number>()
  const parts = field.split(',').map((p) => p.trim()).filter(Boolean)
  for (const part of parts) {
    // */n 步长
    const stepMatch = part.match(/^\*\/(\d+)$/)
    if (stepMatch) {
      const step = parseInt(stepMatch[1], 10)
      for (let v = min; v <= max; v += step) result.add(v)
      continue
    }
    // a-b/n 范围步长
    const rangeStepMatch = part.match(/^(\d+)-(\d+)\/(\d+)$/)
    if (rangeStepMatch) {
      const lo = parseInt(rangeStepMatch[1], 10)
      const hi = parseInt(rangeStepMatch[2], 10)
      const step = parseInt(rangeStepMatch[3], 10)
      for (let v = lo; v <= hi; v += step) result.add(v)
      continue
    }
    // a-b 范围
    const rangeMatch = part.match(/^(\d+)-(\d+)$/)
    if (rangeMatch) {
      const lo = parseInt(rangeMatch[1], 10)
      const hi = parseInt(rangeMatch[2], 10)
      for (let v = lo; v <= hi; v++) result.add(v)
      continue
    }
    // * 通配
    if (part === '*') {
      for (let v = min; v <= max; v++) result.add(v)
      continue
    }
    // 具体数字
    const num = parseInt(part, 10)
    if (!Number.isNaN(num) && num >= min && num <= max) {
      result.add(num)
    }
  }
  return result
}

// 校验 cron 表达式格式
export function validateCronExpression(expr: string): { valid: boolean; error?: string } {
  const fields = expr.trim().split(/\s+/)
  if (fields.length !== 5) {
    return { valid: false, error: 'cron 表达式需为 5 段格式：分 时 日 月 周' }
  }
  for (let i = 0; i < 5; i++) {
    const f = fields[i]
    const cfg = CRON_FIELDS[i]
    // 允许字符：数字 * , - /
    if (!/^[\d*,\-/]+$/.test(f)) {
      return { valid: false, error: `第 ${i + 1} 段（${cfg.name}）含非法字符` }
    }
    // 范围校验：解析后检查是否有值落在合法范围外
    const parsed = parseCronField(f, cfg.min, cfg.max)
    if (parsed.size === 0 && f !== '*') {
      return { valid: false, error: `第 ${i + 1} 段（${cfg.name}）无有效值` }
    }
    // 检查原始数字是否超范围（parseCronField 会静默忽略超范围数字）
    const numTokens = f.match(/\d+/g) || []
    for (const tok of numTokens) {
      const num = parseInt(tok, 10)
      if (num < cfg.min || num > cfg.max) {
        return { valid: false, error: `第 ${i + 1} 段（${cfg.name}）值 ${num} 超出范围 [${cfg.min}, ${cfg.max}]` }
      }
    }
  }
  return { valid: true }
}

// 计算下一次 cron 触发时间（字段级跳跃算法，避免逐分钟扫描）
// 算法：从 from 的下一分钟开始，逐字段（月→日→时→分）检查匹配
// 不匹配时跳到下一个可能匹配的时间点，大幅减少迭代次数
function nextCronRun(cronExpr: string, from: Date): Date | null {
  const fields = cronExpr.trim().split(/\s+/)
  if (fields.length !== 5) return null
  const minuteSet = parseCronField(fields[0], 0, 59)
  const hourSet = parseCronField(fields[1], 0, 23)
  const domSet = parseCronField(fields[2], 1, 31)
  const monthSet = parseCronField(fields[3], 1, 12)
  const dowSet = parseCronField(fields[4], 0, 6)

  // 从 from 下一分钟开始
  const cursor = new Date(from.getTime())
  cursor.setSeconds(0, 0)
  cursor.setMinutes(cursor.getMinutes() + 1)

  // 最多扫描 366 天（防止无效 cron 导致死循环）
  const limitTime = from.getTime() + 366 * 24 * 60 * 60 * 1000
  let iterations = 0
  const MAX_ITERATIONS = 5000 // 安全上限

  while (cursor.getTime() <= limitTime && iterations < MAX_ITERATIONS) {
    iterations++

    // 检查月份
    const mon = cursor.getMonth() + 1
    if (!monthSet.has(mon)) {
      // 跳到下一个月的第一天 0:00
      cursor.setMonth(cursor.getMonth() + 1, 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }

    // 检查日（day-of-month 和 day-of-week 的处理遵循 cron 标准）
    const dom = cursor.getDate()
    const dow = cursor.getDay()
    // cron 标准：如果 dom 和 dow 都不是 *，则任一匹配即可；如果都是 *，则都匹配
    const domIsWildcard = fields[2] === '*'
    const dowIsWildcard = fields[4] === '*'
    const dayMatches = domIsWildcard && dowIsWildcard
      ? true // 都是 *，总是匹配
      : domIsWildcard
        ? dowSet.has(dow)
        : dowIsWildcard
          ? domSet.has(dom)
          : domSet.has(dom) || dowSet.has(dow) // 都指定了，任一匹配

    if (!dayMatches) {
      // 跳到下一天的 0:00
      cursor.setDate(cursor.getDate() + 1)
      cursor.setHours(0, 0, 0, 0)
      continue
    }

    // 检查小时
    const h = cursor.getHours()
    if (!hourSet.has(h)) {
      // 跳到下一小时
      cursor.setHours(cursor.getHours() + 1, 0, 0, 0)
      continue
    }

    // 检查分钟
    const m = cursor.getMinutes()
    if (!minuteSet.has(m)) {
      // 跳到下一分钟
      cursor.setMinutes(cursor.getMinutes() + 1, 0, 0)
      continue
    }

    // 所有字段都匹配
    return new Date(cursor)
  }

  logger.warn('cron 触发时间计算超时', { cronExpr, iterations })
  return null
}

// ----------------------------------------------------
// 工具函数：根据调度类型计算下次执行时间
// ----------------------------------------------------
export function calculateNextRun(
  scheduleType: ScheduleType,
  cronExpression: string,
  intervalMinutes: number,
  from: Date = new Date()
): Date | null {
  switch (scheduleType) {
    case 'cron': {
      if (!cronExpression) return null
      return nextCronRun(cronExpression, from)
    }
    case 'interval': {
      if (!intervalMinutes || intervalMinutes <= 0) return null
      return new Date(from.getTime() + intervalMinutes * 60 * 1000)
    }
    case 'daily': {
      // 明天同一时间
      const next = new Date(from.getTime() + 24 * 60 * 60 * 1000)
      return next
    }
    case 'weekly': {
      // 下周同一时间
      const next = new Date(from.getTime() + 7 * 24 * 60 * 60 * 1000)
      return next
    }
    case 'none':
    default:
      return null
  }
}

// ----------------------------------------------------
// 执行单个任务（调用 hermesChat 处理 prompt，保存结果）
// AI捕手（hunter）任务执行成功后，自动将结果写入知识库「AI进化论」分类
// ----------------------------------------------------
export async function executeScheduledTask(taskId: string): Promise<{ success: boolean; reply: string; error?: string }> {
  const task = await db.task.findUnique({ where: { id: taskId } })
  if (!task) {
    return { success: false, reply: '', error: '任务不存在' }
  }
  if (task.status === 'in_progress') {
    return { success: false, reply: '', error: '任务正在执行，请勿重复触发' }
  }
  const quota = await checkUsageQuotaForUser(task.createdBy || undefined).catch(() => null)
  if (quota && !quota.ok) {
    await db.task.update({
      where: { id: taskId },
      data: {
        result: `[配额不足] ${quota.message}`,
        status: 'failed',
        progress: 0,
      },
    }).catch(() => {})
    return { success: false, reply: '', error: quota.message }
  }
  let prompt = task.prompt || task.title
  const claimed = await db.task.updateMany({
    where: { id: taskId, status: { not: 'in_progress' } },
    data: { status: 'in_progress', progress: 0, result: '' },
  })
  if (claimed.count === 0) {
    return { success: false, reply: '', error: '任务正在执行，请勿重复触发' }
  }
  try {
    const agent = await db.agent.findUnique({
      where: { id: task.agentId },
      select: { type: true, name: true },
    })
    if (agent?.type === 'hunter') {
      const items = await fetchAihotItems({ mode: 'selected', take: 30 })
      const source = items.map((item, index) => `${index + 1}. ${item.title}\n${item.snippet}\n${item.url}`).join('\n\n')
      prompt = `${prompt}\n\n以下为平台已抓取的最新 AI HOT 资讯。基于这些资料完成日报，并补充可验证的分析：\n${source}`
    }
    const { reply } = await hermesChat(
      [{ role: 'user', content: prompt }],
      { agentId: task.agentId, userId: task.createdBy || undefined }
    )
    // 保存结果，更新状态
    await db.task.update({
      where: { id: taskId },
      data: {
        result: reply.slice(0, 10000),
        status: 'completed',
        progress: 100,
      },
    })

    // 后置：hunter 类型任务结果自动写入知识库「AI进化论」
    // 不阻塞主流程，失败仅记日志
    if (agent?.type === 'hunter' && reply.trim().length > 100) {
      try {
        const dateStr = new Date().toISOString().slice(0, 10)
        await createKnowledge({
          title: `AI 日报 ${dateStr}`,
          description: `${agent.name} 自动生成的 AI 前沿资讯日报`,
          category: 'ai-evolution',
          content: reply,
          tags: 'AI日报,自动生成,aihot',
          source: 'api',
          agentId: task.agentId,
        })
        logger.info('AI捕手日报已写入知识库', { taskId, agentId: task.agentId, dateStr })
      } catch (e) {
        logger.warn('AI捕手日报写入知识库失败', { taskId, error: (e as Error).message })
      }
    }

    return { success: true, reply }
  } catch (e) {
    const msg = (e as Error).message
    await db.task.update({
      where: { id: taskId },
      data: {
          result: `[定时执行失败] ${msg}`,
          status: 'failed',
          progress: 0,
      },
    })
    return { success: false, reply: '', error: msg }
  }
}

// ----------------------------------------------------
// 单例调度器
// ----------------------------------------------------
const globalForScheduler = globalThis as unknown as {
  __tagentSchedulerTimer?: ReturnType<typeof setInterval> | null
}
let schedulerTimer: ReturnType<typeof setInterval> | null =
  globalForScheduler.__tagentSchedulerTimer ?? null
let running = false
let lastSloEvaluationAt = 0
let lastFlywheelEvaluationAt = 0
let lastGoalReviewAt = 0
let lastInboxRulesAt = 0
let lastInboxPushAt = 0
let lastInboxPatrolKey = ''
let lastScheduleRulesAt = 0
let lastWeeklyReviewPushKey = ''
let lastDailyPlanAttemptAt = 0
let lastConnectorHistoryPruneAt = 0
let lastUploadCleanupAt = 0
let lastCheckpointCleanupAt = 0
let lastSubscriptionExpireAt = 0
const UPLOAD_CLEANUP_INTERVAL_MS = 60 * 60_000
const CHECKPOINT_CLEANUP_INTERVAL_MS = 6 * 60 * 60_000
const SUBSCRIPTION_EXPIRE_INTERVAL_MS = 60 * 60_000
let lastPushRetryAt = 0
const FLYWHEEL_INTERVAL_MS = 5 * 60_000
const GOAL_REVIEW_INTERVAL_MS = 60_000
const CONNECTOR_HISTORY_PRUNE_INTERVAL_MS = 6 * 60 * 60_000

export async function recoverInterruptedScheduledTasks(): Promise<number> {
  const result = await db.task.updateMany({
    where: { status: 'in_progress' },
    data: {
      status: 'failed',
      progress: 0,
      result: '[服务重启] 任务执行中断，请手动重新运行。',
    },
  })
  return result.count
}

// 检查并执行到期任务
async function tick() {
  if (running) return // 防止重入
  running = true
  const now = new Date()
  try {
    const dueTasks = await db.task.findMany({
      where: {
        scheduleEnabled: true,
        nextRunAt: { not: null, lte: now },
      },
      take: 20,
    })
    for (const task of dueTasks) {
      try {
        // 先更新 lastRunAt / runCount / nextRunAt，避免重复触发
        const nextRunAt = calculateNextRun(
          task.scheduleType as ScheduleType,
          task.cronExpression,
          task.intervalMinutes,
          now
        )
        await db.task.update({
          where: { id: task.id },
          data: {
            lastRunAt: now,
            runCount: { increment: 1 },
            nextRunAt: nextRunAt,
          },
        })
        // 执行任务（异步不阻塞 tick，但顺序执行避免并发冲击）
        await executeScheduledTask(task.id)
      } catch (e) {
        logger.error('任务执行失败', { taskId: task.id, error: (e as Error).message })
      }
    }
  } catch (e) {
    logger.error('tick 出错', { error: (e as Error).message })
  }
  // 前瞻记忆：扫描到期意图并触发，定期清理过期意图
  try {
    const due = await findDueIntentions(now)
    for (const item of due) {
      try {
        await fireIntention(item.id)
      } catch (e) {
        logger.error('前瞻意图触发失败', { id: item.id, error: (e as Error).message })
      }
    }
    // 每小时整点附近做一次过期清理（利用分钟抖动，幂等安全）
    if (now.getMinutes() === 0) {
      await expireStaleIntentions()
    }
  } catch (e) {
    logger.error('前瞻记忆 tick 出错', { error: (e as Error).message })
  } finally {
    running = false
  }

  if (now.getTime() - lastSloEvaluationAt >= 5 * 60_000) {
    lastSloEvaluationAt = now.getTime()
    try {
      const { evaluateSloAlerts } = await import('@/lib/observability-service')
      await evaluateSloAlerts(now.getTime())
    } catch (e) {
      logger.warn('SLO 告警巡检失败', { error: (e as Error).message })
    }
  }

  if (now.getTime() - lastFlywheelEvaluationAt >= FLYWHEEL_INTERVAL_MS) {
    lastFlywheelEvaluationAt = now.getTime()
    try {
      const { evaluateEvolutionFlywheelForAgents } = await import('@/lib/evolution/flywheel')
      await evaluateEvolutionFlywheelForAgents()
    } catch (error) {
      logger.warn('RSI 数据飞轮巡检失败', { error: (error as Error).message })
    }
  }

  if (now.getTime() - lastGoalReviewAt >= GOAL_REVIEW_INTERVAL_MS) {
    lastGoalReviewAt = now.getTime()
    try {
      const { reviewPersonalGoals } = await import('@/lib/personal-goals')
      await reviewPersonalGoals(now)
    } catch (error) {
      logger.warn('Personal Agent 目标巡检失败', { error: (error as Error).message })
    }
    try {
      const { wakeSnoozedInboxItems } = await import('@/lib/personal-inbox')
      await wakeSnoozedInboxItems(now)
    } catch (error) {
      logger.warn('Personal Agent 收件箱唤醒失败', { error: (error as Error).message })
    }
    try {
      const { syncDuePersonalConnectors } = await import('@/lib/personal-connectors')
      await syncDuePersonalConnectors(now)
    } catch (error) {
      logger.warn('Personal Agent 连接器同步失败', { error: (error as Error).message })
    }
    if (now.getTime() - lastPushRetryAt >= 5 * 60_000) {
      lastPushRetryAt = now.getTime()
      try {
        const { retryPersonalPushes } = await import('@/lib/personal-push')
        await retryPersonalPushes(now)
      } catch (error) {
        logger.warn('Personal Agent 主动推送重试失败', { error: (error as Error).message })
      }
    }
    try {
      const { pruneWebhookBatches } = await import('@/lib/personal-webhooks')
      await pruneWebhookBatches(now)
    } catch (error) {
      logger.warn('Personal Agent Webhook 批次清理失败', { error: (error as Error).message })
    }
    if (now.getTime() - lastConnectorHistoryPruneAt >= CONNECTOR_HISTORY_PRUNE_INTERVAL_MS) {
      lastConnectorHistoryPruneAt = now.getTime()
      try {
        const { pruneConnectorSyncHistory } = await import('@/lib/personal-connector-history')
        await pruneConnectorSyncHistory(now)
      } catch (error) {
        logger.warn('Personal Agent 连接器同步历史清理失败', { error: (error as Error).message })
      }
    }
    if (now.getTime() - lastUploadCleanupAt >= UPLOAD_CLEANUP_INTERVAL_MS) {
      lastUploadCleanupAt = now.getTime()
      try {
        const { cleanupUploadDirectory } = await import('@/lib/upload-cleanup')
        await cleanupUploadDirectory(undefined, now.getTime())
      } catch (error) {
        logger.warn('上传目录清理失败', { error: (error as Error).message })
      }
    }
    if (now.getTime() - lastCheckpointCleanupAt >= CHECKPOINT_CLEANUP_INTERVAL_MS) {
      lastCheckpointCleanupAt = now.getTime()
      try {
        const { cleanupAllStaleCheckpoints } = await import('@/lib/memory-growth')
        await cleanupAllStaleCheckpoints()
      } catch (error) {
        logger.warn('记忆检查点清理失败', { error: (error as Error).message })
      }
    }
    if (now.getTime() - lastSubscriptionExpireAt >= SUBSCRIPTION_EXPIRE_INTERVAL_MS) {
      lastSubscriptionExpireAt = now.getTime()
      try {
        const { expireOverdueSubscriptions } = await import('@/lib/payments')
        const count = await expireOverdueSubscriptions(now)
        if (count > 0) logger.info('订阅到期巡检完成', { expired: count })
        const { listSubscriptionReminders } = await import('@/lib/payments')
        const reminders = await listSubscriptionReminders(now)
        if (reminders.length > 0) logger.info('订阅到期提醒巡检完成', { users: reminders.length })
        const { notifyBillingLifecyclePushes } = await import('@/lib/billing-lifecycle-push')
        const pushed = await notifyBillingLifecyclePushes(now)
        if (pushed.attempted > 0) {
          logger.info('订阅生命周期外部触达完成', {
            attempted: pushed.attempted,
            delivered: pushed.delivered,
            failed: pushed.failed,
            skipped: pushed.skipped,
          })
        }
      } catch (error) {
        logger.warn('订阅到期巡检失败', { error: (error as Error).message })
      }
    }
    if (now.getTime() - lastInboxRulesAt >= 5 * 60_000) {
      lastInboxRulesAt = now.getTime()
      try {
        const { applyTriageRulesForAgents } = await import('@/lib/personal-triage-rules')
        await applyTriageRulesForAgents(now)
      } catch (error) {
        logger.warn('Personal Agent 分诊规则执行失败', { error: (error as Error).message })
      }
    }
    if (now.getTime() - lastInboxPushAt >= 5 * 60_000) {
      lastInboxPushAt = now.getTime()
      try {
        const { notifyInboxPriorityPushes } = await import('@/lib/personal-inbox-push')
        await notifyInboxPriorityPushes(now)
      } catch (error) {
        logger.warn('Personal Agent 高优收件推送失败', { error: (error as Error).message })
      }
    }
    const patrolKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}-${now.getHours()}`
    if (patrolKey !== lastInboxPatrolKey) {
      lastInboxPatrolKey = patrolKey
      try {
        const { runInboxPatrols } = await import('@/lib/personal-inbox-patrol')
        await runInboxPatrols(now)
      } catch (error) {
        logger.warn('Personal Agent 收件巡检失败', { error: (error as Error).message })
      }
      try {
        const { reconcileExpiredPatrolExperiments } = await import(
          '@/lib/personal-patrol-experiment-maintenance'
        )
        await reconcileExpiredPatrolExperiments(now)
      } catch (error) {
        logger.warn('Personal Agent 巡检实验维护失败', { error: (error as Error).message })
      }
    }
    if (now.getTime() - lastScheduleRulesAt >= 5 * 60_000) {
      lastScheduleRulesAt = now.getTime()
      try {
        const { applyScheduleRulesForAgents } = await import('@/lib/personal-schedule-rules')
        await applyScheduleRulesForAgents(now)
      } catch (error) {
        logger.warn('Personal Agent 时间块规则执行失败', { error: (error as Error).message })
      }
    }
    const weeklyKey = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}-${now.getHours()}`
    if (now.getTime() - lastDailyPlanAttemptAt >= 5 * 60_000) {
      lastDailyPlanAttemptAt = now.getTime()
      try {
        const { pushDailyPlans } = await import('@/lib/personal-daily-plan')
        await pushDailyPlans(now)
      } catch (error) {
        logger.warn('Personal Agent 每日计划投递失败', { error: (error as Error).message })
      }
    }
    if (weeklyKey !== lastWeeklyReviewPushKey) {
      lastWeeklyReviewPushKey = weeklyKey
      try {
        const { pushWeeklyReviews } = await import('@/lib/personal-review')
        await pushWeeklyReviews(now)
      } catch (error) {
        logger.warn('Personal Agent 周复盘投递失败', { error: (error as Error).message })
      }
    }
  }
}

// 初始化调度器（幂等，多次调用安全）
export function initScheduler() {
  if (schedulerTimer || globalForScheduler.__tagentSchedulerTimer) {
    schedulerTimer = globalForScheduler.__tagentSchedulerTimer ?? schedulerTimer
    return
  }
  // 首次立即检查一次
  tick().catch((e) => logger.error('调度器首次 tick 失败', { error: (e as Error).message }))
  schedulerTimer = setInterval(() => {
    tick().catch((e) => logger.error('调度器 tick 失败', { error: (e as Error).message }))
  }, 60 * 1000)
  globalForScheduler.__tagentSchedulerTimer = schedulerTimer
  if (schedulerTimer && typeof (schedulerTimer as unknown as NodeJS.Timeout).unref === 'function') {
    (schedulerTimer as unknown as NodeJS.Timeout).unref() // 不阻止进程退出
  }
  logger.info('定时任务调度器已启动', { interval: '60s' })
}

// 停止调度器
export function stopScheduler() {
  const activeTimer = schedulerTimer ?? globalForScheduler.__tagentSchedulerTimer
  if (activeTimer) {
    clearInterval(activeTimer)
    schedulerTimer = null
    globalForScheduler.__tagentSchedulerTimer = null
    logger.info('定时任务调度器已停止')
  }
}
