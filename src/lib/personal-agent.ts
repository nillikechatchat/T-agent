import { db } from '@/lib/db'

export interface PersonalBriefItem {
  id: string
  kind: 'task' | 'reminder' | 'approval' | 'task_loop' | 'goal' | 'inbox'
  title: string
  detail: string
  priority: 'urgent' | 'high' | 'medium' | 'low'
  dueAt: string | null
  overdue: boolean
}

export interface PersonalBrief {
  agentId: string
  generatedAt: string
  windowHours: number
  profile: {
    label: string
    content: string
    version: number
  }[]
  attention: PersonalBriefItem[]
  counts: {
    overdueTasks: number
    openTasks: number
    upcomingReminders: number
    pendingApprovals: number
    activeTaskLoops: number
    activeGoals: number
    inboxItems: number
    urgentInbox: number
  }
  nextActions: string[]
}

const PRIORITY_ORDER: Record<PersonalBriefItem['priority'], number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
}

export async function buildPersonalBrief(
  agentId: string,
  options: { now?: Date; windowHours?: number } = {}
): Promise<PersonalBrief> {
  const now = options.now ?? new Date()
  const windowHours = Math.min(72, Math.max(1, Math.floor(options.windowHours ?? 24)))
  const horizon = new Date(now.getTime() + windowHours * 60 * 60 * 1000)

  const [tasks, reminders, approvals, taskLoops, blocks, goals, inboxItems] = await Promise.all([
    db.task.findMany({
      where: { agentId, status: { in: ['pending', 'in_progress'] } },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      take: 50,
    }),
    db.prospectiveMemory.findMany({
      where: {
        agentId,
        status: 'pending',
        OR: [
          { triggerType: 'time', triggerAt: { lte: horizon } },
          { triggerType: 'context' },
        ],
      },
      orderBy: [{ importance: 'desc' }, { createdAt: 'desc' }],
      take: 50,
    }),
    db.approvalSnapshot.findMany({
      where: {
        agentId,
        status: 'pending',
        expiresAt: { gt: now },
      },
      orderBy: [{ approvalLevel: 'desc' }, { createdAt: 'desc' }],
      take: 10,
    }),
    db.taskLoop.findMany({
      where: { agentId, status: { in: ['running', 'paused'] } },
      orderBy: { updatedAt: 'desc' },
      take: 10,
    }),
    db.memoryBlock.findMany({
      where: { agentId, pinned: true },
      orderBy: [{ updatedAt: 'desc' }],
      take: 10,
    }),
    db.personalGoal.findMany({
      where: { agentId, status: { in: ['active', 'waiting_user', 'paused'] } },
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
      take: 10,
    }),
    db.personalInboxItem.findMany({
      where: { agentId, status: { in: ['unread', 'reading'] } },
      orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }, { occurredAt: 'desc' }],
      take: 15,
    }),
  ])

  const attention: PersonalBriefItem[] = []
  for (const task of tasks) {
    const dueAt = task.dueDate ? new Date(task.dueDate) : null
    const overdue = Boolean(dueAt && dueAt.getTime() < now.getTime())
    attention.push({
      id: task.id,
      kind: 'task',
      title: task.title,
      detail: task.description || task.prompt || '',
      priority: (task.priority as PersonalBriefItem['priority']) || 'medium',
      dueAt: dueAt?.toISOString() ?? null,
      overdue,
    })
  }
  for (const reminder of reminders) {
    const dueAt = reminder.triggerAt ? new Date(reminder.triggerAt) : null
    attention.push({
      id: reminder.id,
      kind: 'reminder',
      title: reminder.intention,
      detail: reminder.triggerType === 'context'
        ? `上下文触发：${reminder.contextTags || '未设置关键词'}`
        : '时间触发提醒',
      priority: reminder.importance >= 0.8 ? 'high' : reminder.importance >= 0.5 ? 'medium' : 'low',
      dueAt: dueAt?.toISOString() ?? null,
      overdue: Boolean(dueAt && dueAt.getTime() < now.getTime()),
    })
  }
  for (const approval of approvals) {
    attention.push({
      id: approval.id,
      kind: 'approval',
      title: '待确认的高风险操作',
      detail: approval.pendingToolCall.slice(0, 240),
      priority: approval.approvalLevel === 'critical' || approval.approvalLevel === 'high' ? 'urgent' : 'high',
      dueAt: new Date(approval.expiresAt).toISOString(),
      overdue: false,
    })
  }
  for (const loop of taskLoops) {
    attention.push({
      id: loop.id,
      kind: 'task_loop',
      title: `持续任务：${loop.initialInput.slice(0, 80)}`,
      detail: `第 ${loop.currentTurn}/${loop.maxTurns} 轮 · ${loop.status === 'running' ? '运行中' : '已暂停'}`,
      priority: loop.status === 'running' ? 'medium' : 'low',
      dueAt: null,
      overdue: false,
    })
  }
  for (const goal of goals) {
    attention.push({
      id: goal.id,
      kind: 'goal',
      title: `长期目标：${goal.title}`,
      detail: `${goal.progress}% · ${goal.lastSummary || goal.description || '等待下一步推进'}`,
      priority: (goal.priority as PersonalBriefItem['priority']) || 'medium',
      dueAt: goal.deadline ? new Date(goal.deadline).toISOString() : null,
      overdue: Boolean(goal.deadline && new Date(goal.deadline).getTime() < now.getTime() && goal.status !== 'completed'),
    })
  }
  for (const item of inboxItems) {
    const dueAt = item.dueAt ? new Date(item.dueAt) : item.occurredAt ? new Date(item.occurredAt) : null
    attention.push({
      id: item.id,
      kind: 'inbox',
      title: item.title,
      detail: [item.sender, item.summary || item.content.slice(0, 200)].filter(Boolean).join(' · '),
      priority: (item.priority as PersonalBriefItem['priority']) || 'medium',
      dueAt: dueAt?.toISOString() ?? null,
      overdue: Boolean(item.dueAt && new Date(item.dueAt).getTime() < now.getTime()),
    })
  }
  attention.sort((left, right) => {
    if (left.overdue !== right.overdue) return left.overdue ? -1 : 1
    const priority = PRIORITY_ORDER[left.priority] - PRIORITY_ORDER[right.priority]
    if (priority !== 0) return priority
    if (left.dueAt && right.dueAt) return left.dueAt.localeCompare(right.dueAt)
    return left.dueAt ? -1 : right.dueAt ? 1 : 0
  })

  const counts = {
    overdueTasks: tasks.filter((task) => task.dueDate && new Date(task.dueDate).getTime() < now.getTime()).length,
    openTasks: tasks.length,
    upcomingReminders: reminders.filter((reminder) => reminder.triggerType === 'time').length,
    pendingApprovals: approvals.length,
    activeTaskLoops: taskLoops.length,
    activeGoals: goals.length,
    inboxItems: inboxItems.length,
    urgentInbox: inboxItems.filter((item) => item.priority === 'urgent' || item.priority === 'high').length,
  }
  const nextActions: string[] = []
  if (counts.pendingApprovals > 0) nextActions.push('先处理即将过期的待审批操作')
  if (counts.overdueTasks > 0) nextActions.push(`优先处理 ${counts.overdueTasks} 个已逾期任务`)
  if (counts.upcomingReminders > 0) nextActions.push(`确认未来 ${windowHours} 小时内的 ${counts.upcomingReminders} 条提醒`)
  if (counts.activeTaskLoops > 0) nextActions.push(`检查 ${counts.activeTaskLoops} 个持续任务的进度`)
  if (counts.activeGoals > 0) nextActions.push(`查看 ${counts.activeGoals} 个长期目标的下一步行动`)
  if (counts.urgentInbox > 0) nextActions.push(`先处理 ${counts.urgentInbox} 条高优先级收件箱事件`)
  if (nextActions.length === 0) nextActions.push('当前没有紧急事项，可安排一项重要但不紧急的长期目标')

  return {
    agentId,
    generatedAt: now.toISOString(),
    windowHours,
    profile: blocks.map((block) => ({
      label: block.label,
      content: block.content,
      version: block.version,
    })),
    attention: attention.slice(0, 20),
    counts,
    nextActions,
  }
}
