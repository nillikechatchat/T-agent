import { db } from '@/lib/db'
import { buildPersonalPreferenceMemory } from '@/lib/personal-preference-memory'
import { buildPersonalPreferenceReplay } from '@/lib/personal-preference-replay'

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

/**
 * 把今日简报、活跃目标与收件箱渲染为对话上下文片段。
 * 只读当前 agentId 的数据，不包含其他智能体内容，也不做额外模型调用。
 */
export async function buildPersonalContext(
  agentId: string,
  options: { now?: Date; windowHours?: number; maxAttention?: number; maxGoals?: number; maxInbox?: number } = {}
): Promise<string> {
  const now = options.now ?? new Date()
  const maxAttention = Math.min(20, Math.max(1, Math.floor(options.maxAttention ?? 8)))
  const maxGoals = Math.min(20, Math.max(1, Math.floor(options.maxGoals ?? 6)))
  const maxInbox = Math.min(30, Math.max(1, Math.floor(options.maxInbox ?? 8)))

  const [brief, goals, inbox, preferenceMemory] = await Promise.all([
    buildPersonalBrief(agentId, { now, windowHours: options.windowHours }),
    db.personalGoal.findMany({
      where: { agentId, status: { in: ['active', 'waiting_user', 'paused'] } },
      orderBy: [{ priority: 'desc' }, { updatedAt: 'desc' }],
      select: { id: true, title: true, progress: true, priority: true, status: true, lastSummary: true },
      take: maxGoals,
    }),
    db.personalInboxItem.findMany({
      where: { agentId, status: { in: ['unread', 'reading', 'snoozed'] } },
      orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }, { occurredAt: 'desc' }],
      select: { id: true, title: true, source: true, priority: true, status: true, summary: true },
      take: maxInbox,
    }),
    buildPersonalPreferenceMemory(agentId, { now, windowDays: 30 }).catch(() => null),
  ])
  const preferenceReplay = await buildPersonalPreferenceReplay(agentId, {
    now,
    windowDays: 30,
    memory: preferenceMemory,
  }).catch(() => null)

  const lines: string[] = ['## Personal Agent 当前状态（实时，按需使用，不要逐条复述）']
  lines.push(`### 今日简报（窗口 ${brief.windowHours} 小时）`)
  if (brief.attention.length === 0) {
    lines.push('当前没有需要关注的紧急事项。')
  } else {
    for (const item of brief.attention.slice(0, maxAttention)) {
      lines.push(`- [${item.kind}/${item.priority}${item.overdue ? '/已逾期' : ''}] ${item.title}${item.detail ? `：${item.detail.slice(0, 200)}` : ''}`)
    }
  }
  if (brief.nextActions.length > 0) {
    lines.push(`### 建议下一步\n${brief.nextActions.map((action) => `- ${action}`).join('\n')}`)
  }
  if (goals.length > 0) {
    lines.push('### 活跃长期目标')
    for (const goal of goals) {
      lines.push(`- [${goal.priority}/${goal.status}] ${goal.title}（${goal.progress}%）${goal.lastSummary ? `：${goal.lastSummary.slice(0, 160)}` : ''}`)
    }
  }
  if (inbox.length > 0) {
    lines.push('### 待处理收件箱')
    for (const item of inbox) {
      lines.push(`- [${item.source}/${item.priority}/${item.status}] ${item.title}${item.summary ? `：${item.summary.slice(0, 160)}` : ''}`)
    }
  }
  if (preferenceMemory && preferenceMemory.signals.length > 0) {
    lines.push('### 偏好因果记忆（由行为与反馈推导，非用户明文设定）')
    for (const signal of preferenceMemory.signals.slice(0, 3)) {
      lines.push(
        `- [${signal.kind}/${signal.status}/置信度 ${signal.confidence}%/样本 ${signal.sampleSize}] ${signal.statement}`
      )
    }
    if (preferenceMemory.clarifications.length > 0) {
      lines.push('### 待澄清（与当前请求相关时先问用户确认）')
      for (const clarification of preferenceMemory.clarifications.slice(0, 2)) {
        lines.push(`- ${clarification.question}（${clarification.reason}）`)
      }
    }
  }
  if (preferenceReplay && preferenceReplay.replays.length > 0) {
    const hints = preferenceReplay.replays.filter(
      (entry) => entry.verdict !== 'insufficient' && entry.recommendation !== 'suggest'
    )
    if (hints.length > 0) {
      lines.push('### 偏好回放门控（离线回放与影子执行的自主度约束）')
      for (const entry of hints.slice(0, 2)) {
        lines.push(`- [${entry.kind}/${entry.verdict}/${entry.recommendation}] ${entry.statement}`)
      }
      if (preferenceReplay.shadow.runs > 0) {
        lines.push(`- 影子执行 ${preferenceReplay.shadow.runs} 次，与已投递配置一致率 ${preferenceReplay.shadow.agreementRate}%`)
      }
    }
  }
  lines.push('使用规则：涉及发送、购买、删除或权限变更时仍必须先请求用户确认；不要声称未实际完成的操作已经完成。')
  return lines.join('\n').slice(0, 8000)
}
