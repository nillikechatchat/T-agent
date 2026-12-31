import { db } from '@/lib/db'
import type { AuditAction, AuditLogData } from '@/lib/protocol-stack/types'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('audit')

/**
 * 记录审计日志。
 *
 * 审计写入失败不应阻断业务流程（例如登录、创建用户），因此这里吞掉异常并降级为日志告警。
 * 需要强一致的场景请直接使用 db.auditLog.create。
 */
export async function recordAudit(data: AuditLogData): Promise<void> {
  try {
    await db.auditLog.create({
      data: {
        agentId: data.agentId || '',
        userId: data.userId || '',
        action: data.action,
        resource: data.resource || '',
        details: JSON.stringify(data.details || {}),
        ipAddress: data.ipAddress || '',
        userAgent: data.userAgent || '',
      },
    })
  } catch (e) {
    logger.warn('审计日志写入失败', { action: data.action, error: (e as Error).message })
  }
}

export async function queryAuditLogs(filters: {
  agentId?: string
  userId?: string
  action?: AuditAction
  since?: Date
  until?: Date
  limit?: number
}) {
  const where: Record<string, unknown> = {}
  if (filters.agentId) where.agentId = filters.agentId
  if (filters.userId) where.userId = filters.userId
  if (filters.action) where.action = filters.action
  if (filters.since || filters.until) {
    where.createdAt = {
      ...(filters.since && { gte: filters.since }),
      ...(filters.until && { lte: filters.until }),
    }
  }
  // 上限保护：避免一次性拉取过多记录
  const take = Math.min(Math.max(filters.limit || 100, 1), 1000)
  return db.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take,
  })
}
