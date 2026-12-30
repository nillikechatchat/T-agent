import { db } from '@/lib/db'
import { readMetadata, type InboxStatus } from '@/lib/personal-inbox'
import { recordPersonalOutcome } from '@/lib/personal-flywheel'

export type DailyPlanFeedbackAction = 'done' | 'skip'

export interface DailyPlanFeedbackResult {
  ok: boolean
  reason?: 'invalid' | 'not_found'
  item?: { id: string; status: string; metadata: string }
}

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function externalIdFor(dateKey: string): string {
  return `daily-plan:${dateKey}`
}

function isDailyPlanMetadata(metadata: Record<string, unknown>): boolean {
  return metadata.type === 'daily_plan' && typeof metadata.dateKey === 'string'
}

export async function recordDailyPlanOutcome(input: {
  agentId: string
  dateKey: string
  action: DailyPlanFeedbackAction
  note: string
  metadata: Record<string, unknown>
  priority: string
}) {
  const focusBlockCount = typeof input.metadata.focusBlockCount === 'number'
    ? input.metadata.focusBlockCount
    : 0
  const briefAttentionCount = typeof input.metadata.briefAttentionCount === 'number'
    ? input.metadata.briefAttentionCount
    : 0
  return recordPersonalOutcome({
    agentId: input.agentId,
    source: 'daily_plan_feedback',
    sourceId: `${input.agentId}:${input.dateKey}:${input.action}`,
    inputSummary: `每日计划 ${input.dateKey} ${input.action === 'done' ? '已完成' : '已跳过'}${input.note ? `：${input.note}` : ''}`,
    category: 'personal_daily_plan',
    outcome: {
      dateKey: input.dateKey,
      action: input.action,
      note: input.note,
      priority: input.priority,
      focusBlockCount,
      briefAttentionCount,
    },
  })
}

/**
 * 用户对某天的每日计划给出完成/跳过反馈：
 * 更新收件箱事件状态与 metadata.dailyPlanFeedback，并回流一条 RSI 评估候选。
 */
export async function submitDailyPlanFeedback(
  agentId: string,
  input: { dateKey: string; action: string; note?: string },
  now = new Date()
): Promise<DailyPlanFeedbackResult> {
  const dateKey = typeof input.dateKey === 'string' ? input.dateKey.trim() : ''
  const action = input.action === 'done' || input.action === 'skip' ? input.action : null
  if (!DATE_KEY_PATTERN.test(dateKey) || !action) {
    return { ok: false, reason: 'invalid' }
  }
  const note = typeof input.note === 'string' ? input.note.trim().slice(0, 500) : ''
  const item = await db.personalInboxItem.findFirst({
    where: {
      agentId,
      source: 'manual',
      externalId: externalIdFor(dateKey),
    },
  })
  if (!item) return { ok: false, reason: 'not_found' }
  const metadata = readMetadata(item.metadata)
  if (!isDailyPlanMetadata(metadata)) return { ok: false, reason: 'not_found' }
  const nextMetadata = {
    ...metadata,
    dailyPlanFeedback: {
      action,
      note,
      at: now.toISOString(),
    },
  }
  const updated = await db.personalInboxItem.update({
    where: { id: item.id },
    data: {
      status: action === 'done' ? 'done' : 'archived',
      snoozedUntil: null,
      metadata: JSON.stringify(nextMetadata),
    },
    select: { id: true, status: true, metadata: true },
  })
  await recordDailyPlanOutcome({
    agentId,
    dateKey,
    action,
    note,
    metadata,
    priority: item.priority,
  }).catch(() => {})
  return { ok: true, item: updated }
}

/**
 * 收件箱通用状态更新后的联动：当每日计划事件被标记为 done/archived 时，
 * 自动补充 metadata.dailyPlanFeedback 并回流 RSI；同一动作重复触发不重复记录。
 */
export async function recordDailyPlanFeedbackFromStatus(
  agentId: string,
  item: { id: string; metadata: string; priority: string },
  status: InboxStatus,
  now = new Date()
) {
  if (status !== 'done' && status !== 'archived') return false
  const metadata = readMetadata(item.metadata)
  if (!isDailyPlanMetadata(metadata)) return false
  const action: DailyPlanFeedbackAction = status === 'done' ? 'done' : 'skip'
  const existing = metadata.dailyPlanFeedback && typeof metadata.dailyPlanFeedback === 'object'
    ? metadata.dailyPlanFeedback as Record<string, unknown>
    : null
  if (existing?.action === action) return false
  const dateKey = metadata.dateKey as string
  const nextMetadata = {
    ...metadata,
    dailyPlanFeedback: {
      action,
      note: typeof existing?.note === 'string' ? existing.note : '',
      at: now.toISOString(),
    },
  }
  await db.personalInboxItem.update({
    where: { id: item.id },
    data: { metadata: JSON.stringify(nextMetadata) },
  }).catch(() => {})
  await recordDailyPlanOutcome({
    agentId,
    dateKey,
    action,
    note: '',
    metadata,
    priority: item.priority,
  }).catch(() => {})
  return true
}
