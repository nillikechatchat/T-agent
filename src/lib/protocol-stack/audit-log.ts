import { db } from '@/lib/db'
import type { AuditAction, AuditLogData } from '@/lib/protocol-stack/types'

export async function recordAudit(data: AuditLogData) {
  return db.auditLog.create({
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
  return db.auditLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: filters.limit || 100,
  })
}
