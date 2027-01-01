import { NextRequest, NextResponse } from 'next/server'
import { db } from '@/lib/db'
import { requireSession } from '@/lib/session-guard'
import { getDismissedNotifications, getNotificationPreferences, notificationAgentFilter } from '@/lib/notifications'
import { listOpenBillingAlerts, listSubscriptionReminders, listTrialConversionAlerts } from '@/lib/payments'
import { getBillingPlans } from '@/lib/billing'
import { buildQuotaWarnings, checkUsageQuota } from '@/lib/usage-quota'
import { buildPendingApprovalNotification, listPendingHitlApprovals } from '@/lib/hitl-pending'

export const dynamic = 'force-dynamic'

// 通知中心：聚合近期任务变动、运行告警、系统动态
export async function GET(req: NextRequest) {
  const session = await requireSession(req)
  if (!session.ok) return session.response
  const now = new Date()
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const agentFilter = notificationAgentFilter(session.role, session.userId)

  const [recentTasks, failedRuns, recentConversations, agentCount, taskCount, runCount, preferences, reminders, trialAlerts, billingAlerts, quotaCheck, quotaPausedLoop, pendingApprovals] = await Promise.all([
    db.task.findMany({
      where: { updatedAt: { gte: dayAgo }, ...agentFilter },
      orderBy: { updatedAt: 'desc' },
      take: 8,
      include: { agent: { select: { name: true, type: true } } },
    }),
    db.agentRun.findMany({
      where: { status: 'failed', createdAt: { gte: dayAgo }, ...agentFilter },
      orderBy: { createdAt: 'desc' },
      take: 5,
      include: { agent: { select: { name: true } } },
    }),
    db.conversation.findMany({
      where: { updatedAt: { gte: dayAgo }, ...agentFilter },
      orderBy: { updatedAt: 'desc' },
      take: 4,
      include: { agent: { select: { name: true, type: true } }, _count: { select: { messages: true } } },
    }),
    db.agent.count(session.role === 'admin' ? undefined : { where: { createdBy: session.userId } }),
    db.task.count({ where: { status: { in: ['pending', 'in_progress'] }, ...agentFilter } }),
    db.agentRun.count({ where: { createdAt: { gte: dayAgo }, ...agentFilter } }),
    getNotificationPreferences(),
    listSubscriptionReminders(now, 7).catch(() => []),
    listTrialConversionAlerts(now, 30).catch(() => []),
    listOpenBillingAlerts(session.userId).catch(() => []),
    checkUsageQuota(session.userId, session.role, now).catch(() => null),
    db.taskLoop.findFirst({
      where: {
        createdBy: session.userId,
        status: 'paused',
        result: { contains: '[配额不足' },
      },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, initialInput: true, updatedAt: true },
    }).catch(() => null),
    listPendingHitlApprovals({
      userId: session.userId,
      role: session.role,
      limit: 5,
    }).catch(() => []),
  ])

  // 组装统一通知列表
  type Notification = {
    id: string
    type: 'task' | 'alert' | 'chat' | 'system' | 'billing'
    title: string
    desc: string
    time: string
    agentName?: string
    agentType?: string
    agentId?: string
    severity: 'info' | 'success' | 'warning' | 'error'
    actionView?: 'tasks' | 'chat' | 'agents' | 'analytics' | 'settings' | 'plans'
    actionId?: string
  }

  const notifications: Notification[] = []

  for (const t of recentTasks) {
    // 通知偏好：关闭「任务完成通知」时不推送完成事件
    if (t.status === 'completed' && !preferences.taskDone) continue
    let severity: Notification['severity'] = 'info'
    let title = ''
    if (t.status === 'completed') {
      severity = 'success'
      title = `任务完成 · ${t.title}`
    } else if (t.status === 'failed') {
      severity = 'error'
      title = `任务失败 · ${t.title}`
    } else if (t.status === 'in_progress') {
      severity = 'info'
      title = `进行中 · ${t.title}（${t.progress}%）`
    } else {
      severity = 'warning'
      title = `新任务 · ${t.title}`
    }
    notifications.push({
      id: `task-${t.id}`,
      type: 'task',
      title,
      desc: t.agent?.name ? `指派给 ${t.agent.name}` : '',
      time: t.updatedAt.toISOString(),
      agentName: t.agent?.name,
      agentType: t.agent?.type,
      severity,
      actionView: 'tasks',
      actionId: t.id,
    })
  }

  for (const r of failedRuns) {
    // 通知偏好：关闭「错误告警」时不推送运行异常
    if (!preferences.error) continue
    notifications.push({
      id: `alert-${r.id}`,
      type: 'alert',
      title: `运行异常 · ${r.agent?.name ?? '未知智能体'}`,
      desc: `耗时 ${r.duration}ms，消耗 ${r.tokensUsed} tokens`,
      time: r.createdAt.toISOString(),
      agentName: r.agent?.name,
      severity: 'error',
      actionView: 'analytics',
    })
  }

  for (const c of recentConversations) {
    notifications.push({
      id: `chat-${c.id}`,
      type: 'chat',
      title: `对话更新 · ${c.title}`,
      desc: `${c._count.messages} 条消息 · ${c.agent?.name ?? ''}`,
      time: c.updatedAt.toISOString(),
      agentName: c.agent?.name,
      agentType: c.agent?.type,
      agentId: c.agentId,
      severity: 'info',
      actionView: 'chat',
      actionId: c.id,
    })
  }

  const planNames = new Map(getBillingPlans().map((p) => [p.id, p.name]))
  const billingConversionReminders = reminders.filter(
    (reminder) => reminder.userId === session.userId && !reminder.isTrial
  )
  for (const reminder of billingConversionReminders) {
    const planName = planNames.get(reminder.planId) ?? reminder.planId
    notifications.push({
      id: reminder.id,
      type: 'billing',
      title: reminder.cancelAtPeriodEnd
        ? `订阅即将到期且不会自动续费 · ${planName}`
        : `套餐即将到期 · ${planName}`,
      desc: reminder.cancelAtPeriodEnd
        ? `自动续费已关闭，还有 ${reminder.daysLeft} 天到期（${reminder.currentPeriodEnd.slice(0, 10)}），如需继续使用可恢复续费`
        : `还有 ${reminder.daysLeft} 天到期（${reminder.currentPeriodEnd.slice(0, 10)}）`,
      time: now.toISOString(),
      severity: 'warning',
      actionView: 'plans',
    })
  }

  for (const alert of trialAlerts) {
    if (alert.userId !== session.userId) continue
    const planName = planNames.get(alert.planId) ?? alert.planId
    notifications.push({
      id: alert.id,
      type: 'billing',
      title: alert.isExpired
        ? `免费试用已结束 · ${planName}`
        : `免费试用即将结束 · ${planName}`,
      desc: alert.isExpired
        ? `试用已到期，升级套餐可立即恢复更高额度与主动推进能力`
        : `试用还剩 ${alert.daysLeft} 天，结束后将自动回到默认套餐`,
      time: now.toISOString(),
      severity: alert.isExpired ? 'error' : 'warning',
      actionView: 'plans',
    })
  }

  for (const alert of billingAlerts) {
    notifications.push({
      id: alert.id,
      type: 'billing',
      title: '订阅续费扣款失败',
      desc: `${alert.message}，请尽快更新支付方式以避免服务中断`,
      time: alert.createdAt,
      severity: 'error',
      actionView: 'plans',
    })
  }

  if (quotaCheck) {
    for (const warning of buildQuotaWarnings(quotaCheck.status)) {
      notifications.push({
        id: warning.id,
        type: 'billing',
        title: warning.title,
        desc: warning.desc,
        time: now.toISOString(),
        severity: warning.severity,
        actionView: 'plans',
      })
    }
  }

  if (quotaPausedLoop) {
    const snippet = quotaPausedLoop.initialInput.replace(/\s+/g, ' ').trim().slice(0, 48)
    const desc = snippet
      ? `「${snippet}${quotaPausedLoop.initialInput.length > 48 ? '…' : ''}」已暂停，升级套餐或等待额度重置后可在任务页恢复`
      : '任务循环已暂停，升级套餐或等待额度重置后可在任务页恢复'
    notifications.push({
      id: `quota-paused-${quotaPausedLoop.id}`,
      type: 'billing',
      title: '任务已因额度不足暂停',
      desc,
      time: quotaPausedLoop.updatedAt.toISOString(),
      severity: 'warning',
      actionView: 'plans',
      actionId: quotaPausedLoop.id,
    })
  }

  for (const approval of pendingApprovals) {
    notifications.push(buildPendingApprovalNotification(approval))
  }

  // 按时间倒序
  notifications.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())

  // 获取已删除通知列表（持久化）
  const dismissedIds = await getDismissedNotifications(session.userId)

  // 过滤掉已删除的通知
  const visible = notifications.filter((n) => !dismissedIds.includes(n.id))

  const unread = visible.filter((n) => n.severity === 'error' || n.severity === 'warning').length

  return NextResponse.json({
    notifications: visible.slice(0, 15),
    dismissedIds,
    summary: {
      total: visible.length,
      unread,
      agentCount,
      activeTaskCount: taskCount,
      runsToday: runCount,
    },
  })
}
