// ====================================================
// 前瞻记忆（Prospective Memory）模块
// 对标 Personal Agent 主动式助理趋势：
// 1. 延迟意图登记：对话中捕捉"以后要做什么"的意图
// 2. 时间触发：到点由调度器扫描，生成执行任务
// 3. 上下文触发：新消息命中关键词时提示智能体行动
// 4. 过期治理：长期未触发的意图自动过期，防止记忆堆积
// ====================================================

import { db } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'
import { isQuietHours, quietHoursResumeAt, resolveAgentQuietHours } from '@/lib/personal-quiet-hours'

const logger = createNamedLogger('prospective-memory')

// 意图登记输入
export interface RegisterIntentionInput {
  agentId: string
  intention: string
  conversationId?: string
  triggerType?: 'time' | 'context' | 'manual'
  triggerAt?: Date
  contextTags?: string[]
  importance?: number
  source?: string
  createdBy?: string
}

// 登记一个延迟意图
export async function registerIntention(input: RegisterIntentionInput) {
  const triggerType = input.triggerType ?? 'time'
  if (triggerType === 'time' && !input.triggerAt) {
    throw new Error('time 类型意图必须提供 triggerAt')
  }
  if (triggerType === 'context' && !(input.contextTags && input.contextTags.length)) {
    throw new Error('context 类型意图必须提供 contextTags')
  }
  const record = await db.prospectiveMemory.create({
    data: {
      agentId: input.agentId,
      intention: input.intention,
      conversationId: input.conversationId ?? '',
      triggerType,
      triggerAt: input.triggerAt ?? null,
      contextTags: (input.contextTags ?? []).join(','),
      importance: input.importance ?? 0.6,
      source: input.source ?? 'conversation',
      createdBy: input.createdBy ?? '',
    },
  })
  logger.info('前瞻意图已登记', { id: record.id, agentId: input.agentId, triggerType })
  return record
}

// 到期的时间触发意图（供调度器 tick 调用）
export async function findDueIntentions(now = new Date(), take = 10, agentId?: string) {
  return db.prospectiveMemory.findMany({
    where: {
      ...(agentId ? { agentId } : {}),
      status: 'pending',
      triggerType: 'time',
      triggerAt: { not: null, lte: now },
    },
    orderBy: { importance: 'desc' },
    take,
  })
}

// 对上下文触发意图做关键词匹配，返回命中的待提示意图
export async function matchContextIntentions(agentId: string, text: string, take = 5) {
  const pending = await db.prospectiveMemory.findMany({
    where: { agentId, status: 'pending', triggerType: 'context' },
    orderBy: { importance: 'desc' },
    take: 50,
  })
  const lower = text.toLowerCase()
  return pending.filter((p) =>
    p.contextTags
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .some((tag) => lower.includes(tag))
  ).slice(0, take)
}

// 触发意图：标记状态并创建执行任务，交由现有 hermes 运行时执行
export async function fireIntention(
  id: string,
  options: { respectQuietHours?: boolean } = {}
): Promise<{
  success: boolean
  taskId?: string
  error?: string
  deferred?: boolean
  resumeAt?: string
}> {
  const record = await db.prospectiveMemory.findUnique({ where: { id } })
  if (!record) return { success: false, error: '意图不存在' }
  if (record.status !== 'pending') return { success: false, error: `意图状态为 ${record.status}，不可触发` }
  const quietHours = options.respectQuietHours !== false
    ? await resolveAgentQuietHours(record.agentId).catch(() => null)
    : null
  if (quietHours && isQuietHours(new Date(), quietHours)) {
    const resumeAt = quietHoursResumeAt(new Date(), quietHours)
    if (record.triggerType === 'time') {
      await db.prospectiveMemory.update({
        where: { id },
        data: { triggerAt: resumeAt },
      })
    }
    return {
      success: false,
      deferred: true,
      resumeAt: resumeAt.toISOString(),
      error: `处于免打扰时段，已延后至 ${resumeAt.toISOString()}`,
    }
  }
  try {
    const task = await db.task.create({
      data: {
        agentId: record.agentId,
        title: `[前瞻触发] ${record.intention.slice(0, 60)}`,
        description: record.intention,
        status: 'pending',
        priority: record.importance >= 0.8 ? 'high' : 'medium',
        prompt: `你之前记录过一个延迟意图，现在是行动时机。意图内容：${record.intention}。请执行或给出行动建议。`,
        createdBy: record.createdBy,
      },
    })
    await db.prospectiveMemory.update({
      where: { id },
      data: { status: 'triggered', firedAt: new Date(), firedTaskId: task.id },
    })
    logger.info('前瞻意图已触发', { id, taskId: task.id })
    return { success: true, taskId: task.id }
  } catch (e) {
    logger.error('前瞻意图触发失败', { id, error: (e as Error).message })
    return { success: false, error: (e as Error).message }
  }
}

// 取消意图
export async function cancelIntention(id: string) {
  return db.prospectiveMemory.updateMany({
    where: { id, status: 'pending' },
    data: { status: 'cancelled' },
  })
}

// 记忆卫生：过期治理（超过 expireDays 仍未触发的意图自动过期）
export async function expireStaleIntentions(expireDays = 30, now = new Date()) {
  const cutoff = new Date(now.getTime() - expireDays * 24 * 60 * 60 * 1000)
  const { count } = await db.prospectiveMemory.updateMany({
    where: { status: 'pending', createdAt: { lt: cutoff } },
    data: { status: 'expired' },
  })
  if (count > 0) logger.info(`过期前瞻意图清理：${count} 条`)
  return count
}

// 为对话装配主动提示：到期的意图 + 上下文命中意图的提示文本
export async function buildProactiveHints(agentId: string, incomingText?: string): Promise<string[]> {
  const hints: string[] = []
  try {
    const due = await findDueIntentions(new Date(), 3, agentId)
    for (const d of due) {
      hints.push(`[前瞻记忆·到期] ${d.intention}（请立即行动或确认是否仍需执行）`)
    }
    if (incomingText) {
      const matched = await matchContextIntentions(agentId, incomingText, 3)
      for (const m of matched) {
        hints.push(`[前瞻记忆·时机命中] ${m.intention}（当前对话命中触发条件，请考虑行动）`)
      }
    }
  } catch (e) {
    logger.warn('前瞻提示装配失败', { error: (e as Error).message })
  }
  return hints
}
