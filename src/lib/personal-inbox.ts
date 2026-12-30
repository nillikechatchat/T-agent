import { db } from '@/lib/db'
import { recordPersonalOutcome } from '@/lib/personal-flywheel'
import { isQuietHours, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'

export const INBOX_SOURCES = ['email', 'matrix', 'calendar', 'document', 'manual', 'webhook'] as const
export const INBOX_KINDS = ['message', 'event', 'document', 'mention', 'task'] as const
export const INBOX_STATUSES = ['unread', 'reading', 'done', 'archived', 'snoozed'] as const
export const INBOX_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const

export type InboxSource = (typeof INBOX_SOURCES)[number]
export type InboxKind = (typeof INBOX_KINDS)[number]
export type InboxStatus = (typeof INBOX_STATUSES)[number]
export type InboxPriority = (typeof INBOX_PRIORITIES)[number]

export interface UpsertInboxItemInput {
  agentId: string
  source: InboxSource
  externalId?: string
  kind?: InboxKind
  title: string
  summary?: string
  content?: string
  sender?: string
  url?: string
  priority?: InboxPriority
  occurredAt?: Date | null
  dueAt?: Date | null
  metadata?: Record<string, unknown>
}

function bounded(value: unknown, max: number): string {
  return typeof value === 'string' ? value.slice(0, max) : ''
}

function pick<T extends readonly string[]>(value: unknown, allowed: T, fallback: T[number]): T[number] {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? value as T[number]
    : fallback
}

/**
 * 幂等写入收件箱事件。source + externalId 相同的事件会更新而不是重复创建，
 * 允许邮件轮询、Matrix 回调和日历同步安全重放。
 */
export async function upsertInboxItem(input: UpsertInboxItemInput) {
  const title = bounded(input.title.trim(), 300)
  if (!title) throw new Error('收件箱事件标题不能为空')
  const source = pick(input.source, INBOX_SOURCES, 'manual')
  const externalId = bounded(input.externalId || '', 200) || null
  const data = {
    kind: pick(input.kind, INBOX_KINDS, source === 'calendar' ? 'event' : 'message'),
    title,
    summary: bounded((input.summary || '').trim(), 2000),
    content: bounded(input.content || '', 20000),
    sender: bounded(input.sender || '', 300),
    url: bounded(input.url || '', 2000),
    priority: pick(input.priority, INBOX_PRIORITIES, 'medium'),
    occurredAt: input.occurredAt ?? null,
    dueAt: input.dueAt ?? null,
    metadata: JSON.stringify(input.metadata || {}),
  }
  if (!externalId) {
    return db.personalInboxItem.create({ data: { agentId: input.agentId, source, externalId, ...data } })
  }
  return db.personalInboxItem.upsert({
    where: { agentId_source_externalId: { agentId: input.agentId, source, externalId } },
    create: { agentId: input.agentId, source, externalId, ...data },
    update: data,
  })
}

export async function listInboxItems(
  agentId: string,
  options: { status?: InboxStatus | ''; source?: InboxSource | ''; limit?: number } = {}
) {
  const limit = Math.min(100, Math.max(1, Math.floor(options.limit ?? 50)))
  return db.personalInboxItem.findMany({
    where: {
      agentId,
      ...(options.status ? { status: options.status } : { status: { in: ['unread', 'reading', 'snoozed'] } }),
      ...(options.source ? { source: options.source } : {}),
    },
    orderBy: [
      { dueAt: { sort: 'asc', nulls: 'last' } },
      { occurredAt: { sort: 'desc', nulls: 'last' } },
      { createdAt: 'desc' },
    ],
    take: limit,
  })
}

export async function updateInboxItem(
  agentId: string,
  itemId: string,
  input: { status?: InboxStatus; priority?: InboxPriority; snoozeHours?: number }
) {
  const existing = await db.personalInboxItem.findFirst({ where: { id: itemId, agentId } })
  if (!existing) return null
  const status = input.status ? pick(input.status, INBOX_STATUSES, existing.status as InboxStatus) : undefined
  const snoozeHours = Number.isFinite(input.snoozeHours)
    ? Math.min(720, Math.max(1, Math.floor(input.snoozeHours as number)))
    : undefined
  return db.personalInboxItem.update({
    where: { id: itemId },
    data: {
      ...(status ? { status } : {}),
      ...(input.priority ? { priority: pick(input.priority, INBOX_PRIORITIES, existing.priority as InboxPriority) } : {}),
      ...(status === 'snoozed' && snoozeHours
        ? { snoozedUntil: new Date(Date.now() + snoozeHours * 3_600_000) }
        : status && status !== 'snoozed'
          ? { snoozedUntil: null }
          : {}),
    },
  })
}

/** 把收件箱事件转为普通任务，并记录来源关系，重复转换会复用已有任务 */
export async function convertInboxItemToTask(agentId: string, itemId: string) {
  const item = await db.personalInboxItem.findFirst({ where: { id: itemId, agentId } })
  if (!item) return null
  let metadata: Record<string, unknown> = {}
  try {
    const parsed = JSON.parse(item.metadata || '{}')
    metadata = parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
  } catch {
    metadata = {}
  }
  const convertedTaskId = typeof metadata.convertedTaskId === 'string' ? metadata.convertedTaskId : ''
  if (convertedTaskId) {
    const existing = await db.task.findUnique({ where: { id: convertedTaskId } })
    if (existing) return { item, task: existing, reused: true }
  }
  const task = await db.task.create({
    data: {
      agentId,
      title: `[收件箱] ${item.title}`.slice(0, 180),
      description: (item.summary || item.content).slice(0, 2000),
      status: 'pending',
      priority: item.priority,
      dueDate: item.dueAt,
      scheduleType: 'none',
      scheduleEnabled: false,
      prompt: [
        '你正在处理一条来自个人收件箱的事件。',
        `来源：${item.source}`,
        item.sender ? `发送者：${item.sender}` : '',
        `标题：${item.title}`,
        item.summary ? `摘要：${item.summary}` : '',
        item.content ? `正文：${item.content}` : '',
        item.url ? `链接：${item.url}` : '',
        '请给出可验证的处理结果；涉及发送、购买、删除或权限变更时必须先请求用户确认。',
      ].filter(Boolean).join('\n'),
    },
  })
  const updated = await db.personalInboxItem.update({
    where: { id: item.id },
    data: {
      status: 'done',
      metadata: JSON.stringify({ ...metadata, convertedTaskId: task.id }),
    },
  })
  await recordPersonalOutcome({
    agentId,
    source: 'inbox_converted',
    sourceId: item.id,
    inputSummary: [item.title, item.summary || item.content].filter(Boolean).join('\n').slice(0, 1000),
    category: `personal_inbox_${item.source}`,
    outcome: {
      source: item.source,
      priority: item.priority,
      taskId: task.id,
      title: item.title,
    },
  }).catch(() => {})
  return { item: updated, task, reused: false }
}

/**
 * 将已过静音时间的事件重新恢复为待处理。
 * 处于免打扰时段的智能体会跳过唤醒，等免打扰结束后再处理。
 */
export async function wakeSnoozedInboxItems(now = new Date()): Promise<number> {
  const due = await db.personalInboxItem.findMany({
    where: { status: 'snoozed', snoozedUntil: { not: null, lte: now } },
    select: { id: true, agentId: true },
    take: 200,
  })
  if (due.length === 0) return 0
  const quietByAgent = new Map<string, boolean>()
  const wakeIds: string[] = []
  for (const item of due) {
    if (!quietByAgent.has(item.agentId)) {
      const config = await resolveAgentQuietHours(item.agentId).catch(() => null)
      quietByAgent.set(item.agentId, Boolean(config && isQuietHours(now, config)))
    }
    if (!quietByAgent.get(item.agentId)) wakeIds.push(item.id)
  }
  if (wakeIds.length === 0) return 0
  const result = await db.personalInboxItem.updateMany({
    where: { id: { in: wakeIds }, status: 'snoozed' },
    data: { status: 'unread', snoozedUntil: null },
  })
  return result.count
}
