import { db } from '@/lib/db'
import { isQuietHours, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'
import { resolveActiveScheduleMutes } from '@/lib/personal-schedule-mutes'

export interface PersonalTimeBlock {
  id: string
  kind: 'busy' | 'focus'
  title: string
  detail: string
  startAt: string
  endAt: string
  minutes: number
  priority: 'urgent' | 'high' | 'medium' | 'low'
  goalId: string
  stepId: string
  source: string
  suggestion: boolean
}

export interface PersonalSchedulePlan {
  agentId: string
  generatedAt: string
  windowDays: number
  timezone: string
  workHours: { start: number; end: number }
  focusMinutes: number
  blocks: PersonalTimeBlock[]
  unscheduled: Array<{
    title: string
    reason: string
    goalId: string
    stepId: string
  }>
  totals: {
    busyMinutes: number
    focusMinutes: number
    scheduledItems: number
    unscheduledItems: number
  }
  notes: string[]
}

export interface PersonalScheduleOptions {
  now?: Date
  days?: number
  workStartHour?: number
  workEndHour?: number
  focusMinutes?: number
}

export interface AcceptScheduleBlockInput {
  goalId: string
  stepId: string
  startAt: string
  endAt: string
}

const PRIORITY_RANK: Record<string, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
}

interface Interval {
  start: number
  end: number
}

function resolveTimeZone(configured: string): string {
  if (configured) {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: configured }).format(new Date())
      return configured
    } catch {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
}

function zonedDateParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date)
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value || 0)
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour'),
    minute: value('minute'),
  }
}

function zonedOffsetMs(date: Date, timeZone: string): number {
  const parts = zonedDateParts(date, timeZone)
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute)
  return asUtc - date.getTime()
}

function zonedTimeToDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string
): Date {
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute))
  let result = new Date(guess.getTime() - zonedOffsetMs(guess, timeZone))
  result = new Date(guess.getTime() - zonedOffsetMs(result, timeZone))
  return result
}

function addZonedDays(year: number, month: number, day: number, offset: number) {
  const next = new Date(Date.UTC(year, month - 1, day + offset))
  return {
    year: next.getUTCFullYear(),
    month: next.getUTCMonth() + 1,
    day: next.getUTCDate(),
  }
}

function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = [...intervals].filter((interval) => interval.end > interval.start)
    .sort((left, right) => left.start - right.start)
  const merged: Interval[] = []
  for (const interval of sorted) {
    const last = merged[merged.length - 1]
    if (last && interval.start <= last.end) {
      last.end = Math.max(last.end, interval.end)
    } else {
      merged.push({ ...interval })
    }
  }
  return merged
}

function subtractIntervals(available: Interval, blocked: Interval[]): Interval[] {
  const result: Interval[] = []
  let cursor = available.start
  for (const interval of mergeIntervals(blocked)) {
    if (interval.end <= cursor || interval.start >= available.end) continue
    if (interval.start > cursor) {
      result.push({ start: cursor, end: Math.min(interval.start, available.end) })
    }
    cursor = Math.max(cursor, interval.end)
    if (cursor >= available.end) break
  }
  if (cursor < available.end) result.push({ start: cursor, end: available.end })
  return result.filter((interval) => interval.end > interval.start)
}

function roundUpToHalfHour(timestamp: number): number {
  return Math.ceil(timestamp / 1_800_000) * 1_800_000
}

export async function buildPersonalSchedule(
  agentId: string,
  options: PersonalScheduleOptions = {}
): Promise<PersonalSchedulePlan> {
  const now = options.now ?? new Date()
  const windowDays = Math.min(7, Math.max(1, Math.floor(options.days ?? 5)))
  const workStartHour = Math.min(23, Math.max(0, Math.floor(options.workStartHour ?? 9)))
  const workEndHour = Math.min(24, Math.max(workStartHour + 1, Math.floor(options.workEndHour ?? 18)))
  const focusMinutes = Math.min(240, Math.max(15, Math.floor(options.focusMinutes ?? 50)))

  const [goals, inbox, quietHours, mutedSteps] = await Promise.all([
    db.personalGoal.findMany({
      where: { agentId, status: { in: ['active', 'waiting_user'] } },
      orderBy: [{ priority: 'desc' }, { deadline: 'asc' }],
      include: {
        steps: { orderBy: { position: 'asc' }, where: { status: { in: ['pending', 'failed'] } } },
      },
      take: 20,
    }),
    db.personalInboxItem.findMany({
      where: { agentId, status: { in: ['unread', 'reading'] } },
      orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }],
      take: 100,
    }),
    resolveAgentQuietHours(agentId).catch(() => null),
    resolveActiveScheduleMutes(agentId, now),
  ])

  const timeZone = resolveTimeZone(quietHours?.timezone || '')
  const blocks: PersonalTimeBlock[] = []
  const unscheduled: PersonalSchedulePlan['unscheduled'] = []
  const blocked: Interval[] = []
  const windowStart = now.getTime()
  const windowEnd = windowStart + windowDays * 86_400_000

  for (const item of inbox) {
    if (item.source !== 'calendar' || item.kind !== 'event') continue
    const start = item.occurredAt || item.dueAt
    if (!start) continue
    const end = item.dueAt && item.dueAt > start
      ? item.dueAt
      : new Date(start.getTime() + 60 * 60_000)
    const startMs = start.getTime()
    const endMs = end.getTime()
    if (endMs < windowStart || startMs > windowEnd) continue
    const priority = ['urgent', 'high', 'medium', 'low'].includes(item.priority)
      ? item.priority as PersonalTimeBlock['priority']
      : 'medium'
    blocks.push({
      id: `busy:${item.id}`,
      kind: 'busy',
      title: item.title,
      detail: item.summary || item.sender || '',
      startAt: start.toISOString(),
      endAt: end.toISOString(),
      minutes: Math.max(1, Math.round((endMs - startMs) / 60_000)),
      priority,
      goalId: '',
      stepId: '',
      source: item.source,
      suggestion: false,
    })
    blocked.push({ start: startMs, end: endMs })
  }

  const muteByStep = new Map(mutedSteps.map((mute) => [
    `${mute.goalId}:${mute.stepId}`,
    mute,
  ]))
  const candidates = goals
    .flatMap((goal) => goal.steps.map((step) => ({
      goalId: goal.id,
      goalTitle: goal.title,
      stepId: step.id,
      title: step.title,
      detail: step.description || goal.description || '',
      priority: ['urgent', 'high', 'medium', 'low'].includes(goal.priority)
        ? goal.priority as PersonalTimeBlock['priority']
        : 'medium',
      deadline: goal.deadline?.getTime() ?? Number.POSITIVE_INFINITY,
      failed: step.status === 'failed',
    })))
    .filter((candidate) => {
      const mute = muteByStep.get(`${candidate.goalId}:${candidate.stepId}`)
      if (!mute) return true
      unscheduled.push({
        title: candidate.title,
        reason: `已静音至 ${mute.until}`,
        goalId: candidate.goalId,
        stepId: candidate.stepId,
      })
      return false
    })
    .sort((left, right) =>
      PRIORITY_RANK[right.priority] - PRIORITY_RANK[left.priority]
      || left.deadline - right.deadline
      || Number(right.failed) - Number(left.failed)
    )

  const blockedWindows = mergeIntervals(blocked)
  let candidateIndex = 0
  for (let offset = 0; offset < windowDays; offset += 1) {
    const base = zonedDateParts(now, timeZone)
    const day = addZonedDays(base.year, base.month, base.day, offset)
    const dayStart = zonedTimeToDate(day.year, day.month, day.day, workStartHour, 0, timeZone)
    const dayEnd = zonedTimeToDate(day.year, day.month, day.day, workEndHour, 0, timeZone)
    const available = dayStart.getTime() < now.getTime()
      ? { start: now.getTime(), end: dayEnd.getTime() }
      : { start: dayStart.getTime(), end: dayEnd.getTime() }
    if (available.end <= available.start) continue
    if (quietHours?.enabled) {
      const quietStart = quietHours.start
      const quietEnd = quietHours.end
      const quietBlocked: Interval[] = []
      const dayKeys = new Set([-1, 0, 1])
      for (const dayOffset of dayKeys) {
        const shifted = addZonedDays(day.year, day.month, day.day, dayOffset)
        const startDate = zonedTimeToDate(
          shifted.year, shifted.month, shifted.day,
          Number(quietStart.slice(0, 2)), Number(quietStart.slice(3, 5)),
          timeZone
        )
        const endDate = zonedTimeToDate(
          shifted.year, shifted.month, shifted.day,
          Number(quietEnd.slice(0, 2)), Number(quietEnd.slice(3, 5)),
          timeZone
        )
        quietBlocked.push({ start: startDate.getTime(), end: endDate.getTime() })
      }
      blockedWindows.push(...quietBlocked)
    }
    for (const interval of subtractIntervals(available, blockedWindows)) {
      let cursor = roundUpToHalfHour(interval.start)
      while (candidateIndex < candidates.length) {
        const slotStart = roundUpToHalfHour(cursor)
        const slotEnd = slotStart + focusMinutes * 60_000
        if (slotEnd > interval.end) break
        const candidate = candidates[candidateIndex]
        candidateIndex += 1
        blocks.push({
          id: `focus:${candidate.goalId}:${candidate.stepId}`,
          kind: 'focus',
          title: candidate.title,
          detail: candidate.goalTitle,
          startAt: new Date(slotStart).toISOString(),
          endAt: new Date(slotEnd).toISOString(),
          minutes: focusMinutes,
          priority: candidate.priority,
          goalId: candidate.goalId,
          stepId: candidate.stepId,
          source: 'goal_step',
          suggestion: true,
        })
        cursor = slotEnd + 10 * 60_000
      }
      if (candidateIndex >= candidates.length) break
    }
  }

  for (const candidate of candidates.slice(candidateIndex)) {
    unscheduled.push({
      title: candidate.title,
      reason: '未来窗口内没有足够的空闲时间块',
      goalId: candidate.goalId,
      stepId: candidate.stepId,
    })
  }

  blocks.sort((left, right) => left.startAt.localeCompare(right.startAt))
  const busyMinutes = blocks
    .filter((block) => block.kind === 'busy')
    .reduce((total, block) => total + block.minutes, 0)
  const focusTotal = blocks
    .filter((block) => block.kind === 'focus')
    .reduce((total, block) => total + block.minutes, 0)
  return {
    agentId,
    generatedAt: now.toISOString(),
    windowDays,
    timezone: timeZone,
    workHours: { start: workStartHour, end: workEndHour },
    focusMinutes,
    blocks,
    unscheduled,
    totals: {
      busyMinutes,
      focusMinutes: focusTotal,
      scheduledItems: blocks.filter((block) => block.kind === 'focus').length,
      unscheduledItems: unscheduled.length,
    },
    notes: [
      '时间块仅为建议，不会写入外部日历、修改任务截止时间或自动执行',
      `按 ${timeZone} 的 ${String(workStartHour).padStart(2, '0')}:00–${String(workEndHour).padStart(2, '0')}:00 工作时间规划`,
    ],
  }
}

export function currentQuietHoursSummary(
  now: Date,
  quietHours: { enabled: boolean; start: string; end: string; timezone: string } | null
): { active: boolean; timezone: string } {
  return {
    active: Boolean(quietHours && isQuietHours(now, quietHours)),
    timezone: quietHours?.timezone || '',
  }
}

function icalEscape(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
}

function icalUtc(date: Date): string {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')
}

function icalUid(block: PersonalTimeBlock): string {
  const base = `${block.id}-${Date.parse(block.startAt)}`.replace(/[^a-zA-Z0-9._-]+/g, '-')
  return `${base.slice(0, 180)}@tagent.local`
}

/** 将建议专注块导出为 iCalendar 内容；只导出 focus 建议，不包含已有忙碌事件。 */
export function buildScheduleIcal(plan: PersonalSchedulePlan): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//T-agent//Personal Schedule//ZH-CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:T-agent 时间块',
  ]
  const stamp = icalUtc(new Date(plan.generatedAt))
  for (const block of plan.blocks.filter((item) => item.kind === 'focus')) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icalUid(block)}`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${icalUtc(new Date(block.startAt))}`,
      `DTEND:${icalUtc(new Date(block.endAt))}`,
      `SUMMARY:${icalEscape(`[专注] ${block.title}`)}`,
      `DESCRIPTION:${icalEscape([block.detail, `建议时间块，来自 T-agent（${block.goalId} / ${block.stepId}）`].filter(Boolean).join('\n'))}`,
      'STATUS:TENTATIVE',
      'END:VEVENT'
    )
  }
  lines.push('END:VCALENDAR')
  return `${lines.join('\r\n')}\r\n`
}

/**
 * 接受一个建议专注块，把它写回为待执行任务。
 * 目标/步骤与冲突都在服务端重新校验；同一目标步骤同一开始时间幂等复用任务。
 */
export async function acceptScheduleBlock(agentId: string, input: AcceptScheduleBlockInput) {
  const start = new Date(input.startAt)
  const end = new Date(input.endAt)
  if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime())) {
    return { ok: false as const, reason: 'invalid' as const }
  }
  const minutes = Math.round((end.getTime() - start.getTime()) / 60_000)
  if (minutes < 15 || minutes > 240) {
    return { ok: false as const, reason: 'invalid' as const }
  }
  if (start.getTime() < Date.now() - 5 * 60_000) {
    return { ok: false as const, reason: 'past' as const }
  }
  const goal = await db.personalGoal.findFirst({
    where: { id: input.goalId, agentId },
    include: { steps: { where: { id: input.stepId } } },
  })
  if (!goal || goal.steps.length === 0) {
    return { ok: false as const, reason: 'not_found' as const }
  }
  const step = goal.steps[0]
  if (step.status === 'completed') {
    return { ok: false as const, reason: 'closed' as const }
  }
  const blockKey = `${goal.id}:${step.id}:${start.toISOString()}`
  const existing = await db.task.findFirst({
    where: { agentId, description: { contains: blockKey } },
  })
  if (existing) return { ok: true as const, task: existing, reused: true }

  const events = await db.personalInboxItem.findMany({
    where: {
      agentId,
      source: 'calendar',
      kind: 'event',
      status: { in: ['unread', 'reading', 'snoozed'] },
    },
    take: 100,
  })
  for (const event of events) {
    const eventStart = event.occurredAt || event.dueAt
    if (!eventStart) continue
    const eventEnd = event.dueAt && event.dueAt > eventStart
      ? event.dueAt
      : new Date(eventStart.getTime() + 60 * 60_000)
    if (start < eventEnd && end > eventStart) {
      return { ok: false as const, reason: 'calendar_conflict' as const }
    }
  }

  const priority = ['urgent', 'high', 'medium', 'low'].includes(goal.priority)
    ? goal.priority
    : 'medium'
  const task = await db.task.create({
    data: {
      agentId,
      title: `[时间块] ${step.title}`.slice(0, 180),
      description: [
        `专注时间块：${start.toISOString()} — ${end.toISOString()}`,
        `长期目标：${goal.title}`,
        `当前步骤：${step.title}`,
        step.description || goal.description || '',
        `[schedule-block:${blockKey}]`,
      ].filter(Boolean).join('\n').slice(0, 4000),
      status: 'pending',
      priority,
      dueDate: end,
      scheduleType: 'none',
      scheduleEnabled: false,
      createdBy: goal.createdBy,
      prompt: [
        '你正在执行一个已由用户接受的专注时间块。',
        `长期目标：${goal.title}`,
        `成功标准：${goal.successCriteria || '未设置'}`,
        `当前步骤：${step.title}`,
        step.description ? `步骤说明：${step.description}` : '',
        '请在时间块内推进该步骤并给出可验证结果；涉及发送、购买、删除或权限变更时必须先请求用户确认。',
      ].filter(Boolean).join('\n'),
    },
  })
  return { ok: true as const, task, reused: false }
}
