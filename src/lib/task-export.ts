export interface ExportableTask {
  id: string
  title: string
  description?: string | null
  status?: string | null
  priority?: string | null
  progress?: number | null
  result?: string | null
  dueDate?: string | null
  createdAt?: string | null
  updatedAt?: string | null
  agent?: { id?: string; name?: string; type?: string } | null
  scheduleType?: string | null
  cronExpression?: string | null
  intervalMinutes?: number | null
  scheduleEnabled?: boolean | null
  lastRunAt?: string | null
  nextRunAt?: string | null
  runCount?: number | null
  prompt?: string | null
}

const STATUS_LABELS: Record<string, string> = {
  pending: '待处理',
  in_progress: '进行中',
  completed: '已完成',
  failed: '失败',
}

const PRIORITY_LABELS: Record<string, string> = {
  low: '低',
  medium: '中',
  high: '高',
  urgent: '紧急',
}

const SCHEDULE_LABELS: Record<string, string> = {
  none: '不定时',
  cron: 'Cron 表达式',
  interval: '固定间隔',
  daily: '每天',
  weekly: '每周',
}

function formatDate(value?: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('zh-CN', { hour12: false })
}

function appendSection(lines: string[], title: string, body?: string | null): void {
  const text = body?.trim()
  if (!text) return
  lines.push(`## ${title}`, '', text, '')
}

export function renderTaskMarkdown(task: ExportableTask): string {
  const status = STATUS_LABELS[task.status || ''] || task.status || '—'
  const priority = PRIORITY_LABELS[task.priority || ''] || task.priority || '—'
  const schedule = SCHEDULE_LABELS[task.scheduleType || ''] || task.scheduleType || '不定时'
  const lines = [
    `# ${task.title || '未命名任务'}`,
    '',
    `- 任务 ID：\`${task.id}\``,
    `- 状态：${status}`,
    `- 优先级：${priority}`,
    `- 进度：${task.progress ?? 0}%`,
    `- 所属智能体：${task.agent?.name || '未指定'}`,
    `- 创建时间：${formatDate(task.createdAt)}`,
    `- 更新时间：${formatDate(task.updatedAt)}`,
    `- 截止时间：${formatDate(task.dueDate)}`,
    `- 调度方式：${schedule}${task.scheduleEnabled ? '（已启用）' : ''}`,
    '',
  ]
  if (task.scheduleType === 'cron' && task.cronExpression) {
    lines.push(`- Cron 表达式：\`${task.cronExpression}\``)
  }
  if (task.scheduleType === 'interval' && task.intervalMinutes) {
    lines.push(`- 间隔分钟数：${task.intervalMinutes}`)
  }
  if (task.runCount !== undefined && task.runCount !== null) {
    lines.push(`- 已执行次数：${task.runCount}`)
  }
  if (task.lastRunAt || task.nextRunAt) {
    lines.push(
      `- 上次执行：${formatDate(task.lastRunAt)}`,
      `- 下次执行：${formatDate(task.nextRunAt)}`,
    )
  }
  lines.push('')

  appendSection(lines, '任务描述', task.description)
  appendSection(lines, '执行提示词', task.prompt)
  appendSection(lines, '执行结果', task.result)

  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
}

export function makeTaskFilename(title?: string | null): string {
  const cleaned = (title || '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
  return `${cleaned || 'task-report'}.md`
}
