// ====================================================
// HITL 审批流程引擎
// 将"约束阻断"升级为"审批-中断-续接"工作流
// 四级审批：LOW（日志）/ MEDIUM（同会话缓存）/ HIGH（每次审批）/ CRITICAL（二次确认）
// ====================================================

import { randomUUID } from 'crypto'
import { db } from '@/lib/db'
import { logger } from '@/lib/logger'
import type { ChatMessage } from '@/lib/llm'

// ====================================================
// 类型定义
// ====================================================

export enum ApprovalLevel {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical'
}

type DbApprovalSnapshot = {
    id: string
    agentId: string
    conversationId: string
    pendingToolCall: string
    approvalLevel: string
    status: string
    chatMessages: string
    fullReply: string
    fullThinking: string
    toolTurn: number
    modifiedArgs: string | null
    decisionBy: string | null
    decidedAt: Date | null
    createdAt: Date
    expiresAt: Date
    updatedAt: Date
  }

  function dbToSnapshot(s: DbApprovalSnapshot): HITLSnapshot {
    return {
      id: s.id,
      agentId: s.agentId,
      conversationId: s.conversationId,
      pendingToolCall: JSON.parse(s.pendingToolCall),
      approvalLevel: s.approvalLevel as ApprovalLevel,
      status: s.status as HITLStatus,
      chatMessages: s.chatMessages,
      fullReply: s.fullReply,
      fullThinking: s.fullThinking,
      toolTurn: s.toolTurn,
      modifiedArgs: s.modifiedArgs ? JSON.parse(s.modifiedArgs) : undefined,
      decisionBy: s.decisionBy || undefined,
      decidedAt: s.decidedAt || undefined,
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
    }
  }

export interface ApprovalRule {
  toolName: string
  level: ApprovalLevel
  condition?: (args: Record<string, unknown>) => boolean
  autoApprovePattern?: RegExp
  description: string
}

export type HITLStatus = 'pending' | 'approved' | 'rejected' | 'modified' | 'expired' | 'cancelled'

export interface PendingToolCall {
  name: string
  args: Record<string, unknown>
  callId: string
}

export interface HITLSnapshot {
  id: string
  agentId: string
  conversationId: string
  pendingToolCall: PendingToolCall
  approvalLevel: ApprovalLevel
  status: HITLStatus
  chatMessages: string
  fullReply: string
  fullThinking: string
  toolTurn: number
  modifiedArgs?: Record<string, unknown>
  decisionBy?: string
  decidedAt?: Date
  createdAt: Date
  expiresAt: Date
}

// ====================================================
// 默认审批规则
// ====================================================

const DEFAULT_RULES: ApprovalRule[] = [
  { toolName: 'read_file', level: ApprovalLevel.LOW, description: '读取文件' },
  { toolName: 'write_file', level: ApprovalLevel.HIGH, description: '写入文件' },
  { toolName: 'delete_file', level: ApprovalLevel.CRITICAL, description: '删除文件' },
  { toolName: 'shell', level: ApprovalLevel.CRITICAL, description: '执行 Shell 命令' },
  { toolName: 'web_fetch', level: ApprovalLevel.MEDIUM, description: '网页抓取' },
  { toolName: 'database_query', level: ApprovalLevel.HIGH, description: '数据库查询' },
  { toolName: 'database_execute', level: ApprovalLevel.CRITICAL, description: '数据库变更' },
  { toolName: 'git_commit', level: ApprovalLevel.HIGH, description: 'Git 提交' },
  { toolName: 'git_push', level: ApprovalLevel.CRITICAL, description: 'Git 推送' },
  { toolName: 'memory_save', level: ApprovalLevel.MEDIUM, description: '保存记忆' },
  { toolName: 'memory_delete', level: ApprovalLevel.HIGH, description: '删除记忆' },
]

// ====================================================
// HITLManager 核心类
// ====================================================

class HITLManager {
  private rules: ApprovalRule[] = [...DEFAULT_RULES]
  // 同会话缓存：conversationId -> Set<toolName>（MEDIUM 级别已批准的工具）
  private sessionCache = new Map<string, Set<string>>()
  private sessionAllowAll = new Set<string>()
  private expiryMs = 30 * 60 * 1000 // 30 分钟超时

  setRules(rules: ApprovalRule[]): void {
    this.rules = rules
  }

  addRule(rule: ApprovalRule): void {
    this.rules.push(rule)
  }

  getRules(): ApprovalRule[] {
    return [...this.rules]
  }

  /**
   * 检查工具调用是否需要暂停等待审批，返回审批级别
   * 返回 null 表示不需要暂停，直接执行
   */
  async shouldPause(
    toolName: string,
    args: Record<string, unknown>,
    agentId: string,
    conversationId?: string
  ): Promise<ApprovalLevel | null> {
    const rule = this.rules.find(r => {
      const nameMatch = r.toolName === toolName || r.toolName === '*'
      if (!nameMatch) return false
      if (r.condition && !r.condition(args)) return false
      return true
    })

    if (!rule) return null

    if (conversationId && this.sessionAllowAll.has(conversationId)) return null

    // LOW：不暂停
    if (rule.level === ApprovalLevel.LOW) return null

    // 自动放行模式匹配
    if (rule.autoApprovePattern) {
      const argsStr = JSON.stringify(args)
      if (rule.autoApprovePattern.test(argsStr)) return null
    }

    // MEDIUM：同会话缓存
    if (rule.level === ApprovalLevel.MEDIUM && conversationId) {
      const approved = this.sessionCache.get(conversationId)
      if (approved?.has(toolName)) return null
    }

    return rule.level
  }

  /**
   * 标记 MEDIUM 级别工具在同会话中已被批准
   */
  markSessionApproved(conversationId: string, toolName: string): void {
    if (!this.sessionCache.has(conversationId)) {
      this.sessionCache.set(conversationId, new Set())
    }
    this.sessionCache.get(conversationId)!.add(toolName)
  }

  allowAllForSession(conversationId: string): void {
    this.sessionAllowAll.add(conversationId)
  }

  isAllowAllForSession(conversationId?: string): boolean {
    return Boolean(conversationId && this.sessionAllowAll.has(conversationId))
  }

  /**
   * 清除会话缓存
   */
  clearSessionCache(conversationId: string): void {
    this.sessionCache.delete(conversationId)
    this.sessionAllowAll.delete(conversationId)
  }

  /**
   * 创建审批快照（暂停执行）
   */
  async createSnapshot(data: {
    agentId: string
    conversationId: string
    pendingToolCall: PendingToolCall
    approvalLevel: ApprovalLevel
    chatMessages: ChatMessage[]
    fullReply: string
    fullThinking: string
    toolTurn: number
  }): Promise<HITLSnapshot> {
    const id = `hitl_${Date.now()}_${randomUUID().slice(0, 8)}`
    const now = new Date()
    const expiresAt = new Date(now.getTime() + this.expiryMs)

    let created: { id: string; agentId: string; conversationId: string; pendingToolCall: string; approvalLevel: string; status: string; chatMessages: string; fullReply: string; fullThinking: string; toolTurn: number; modifiedArgs: string | null; decisionBy: string | null; decidedAt: Date | null; createdAt: Date; expiresAt: Date; updatedAt: Date } | null = null

    try {
      created = await db.approvalSnapshot.create({
        data: {
          id,
          agentId: data.agentId,
          conversationId: data.conversationId,
          pendingToolCall: JSON.stringify(data.pendingToolCall),
          approvalLevel: data.approvalLevel,
          status: 'pending',
          chatMessages: JSON.stringify(data.chatMessages),
          fullReply: data.fullReply,
          fullThinking: data.fullThinking,
          toolTurn: data.toolTurn,
          expiresAt,
        },
      })
    } catch {
      // DB 创建失败不阻塞
    }

    const snapshot: HITLSnapshot = created
      ? {
          id: created.id,
          agentId: created.agentId,
          conversationId: created.conversationId,
          pendingToolCall: JSON.parse(created.pendingToolCall),
          approvalLevel: created.approvalLevel as ApprovalLevel,
          status: created.status as HITLStatus,
          chatMessages: created.chatMessages,
          fullReply: created.fullReply,
          fullThinking: created.fullThinking,
          toolTurn: created.toolTurn,
          modifiedArgs: created.modifiedArgs ? JSON.parse(created.modifiedArgs) : undefined,
          decisionBy: created.decisionBy || undefined,
          decidedAt: created.decidedAt || undefined,
          createdAt: created.createdAt,
          expiresAt: created.expiresAt,
        }
      : {
          id,
          agentId: data.agentId,
          conversationId: data.conversationId,
          pendingToolCall: data.pendingToolCall,
          approvalLevel: data.approvalLevel,
          status: 'pending',
          chatMessages: JSON.stringify(data.chatMessages),
          fullReply: data.fullReply,
          fullThinking: data.fullThinking,
          toolTurn: data.toolTurn,
          createdAt: now,
          expiresAt,
        }

    logger.info('HITL 快照已创建', {
      snapshotId: id,
      agentId: data.agentId,
      toolName: data.pendingToolCall.name,
      level: data.approvalLevel,
    })

    return snapshot
  }

  /**
   * 获取待审批列表
   */
  async getPendingApprovals(agentId?: string): Promise<HITLSnapshot[]> {
    try {
      const where: Record<string, unknown> = { status: 'pending' }
      if (agentId) where.agentId = agentId

      const snapshots = await db.approvalSnapshot.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        take: 50,
      })

      // 清理过期快照
      const now = new Date()
      const expired = snapshots.filter(s => s.expiresAt < now)
      if (expired.length > 0) {
        await db.approvalSnapshot.updateMany({
          where: { id: { in: expired.map(s => s.id) } },
          data: { status: 'expired' },
        })
      }

      return snapshots
        .filter(s => s.status === 'pending')
        .map(s => dbToSnapshot(s))
    } catch {
      return []
    }
  }

  /**
   * 获取单个快照
   */
  async getSnapshot(snapshotId: string): Promise<HITLSnapshot | null> {
    try {
      const s = await db.approvalSnapshot.findUnique({ where: { id: snapshotId } })
      if (!s) return null

      return dbToSnapshot(s)
    } catch {
      return null
    }
  }

  /**
   * 处理审批决定
   */
  async handleDecision(
    snapshotId: string,
    decision: 'approved' | 'rejected',
    modifiedArgs?: Record<string, unknown>,
    userId?: string,
  ): Promise<HITLSnapshot | null> {
    const snapshot = await this.getSnapshot(snapshotId)
    if (!snapshot) return null
    if (snapshot.status !== 'pending') return snapshot
    if (snapshot.expiresAt < new Date()) {
      try {
        await db.approvalSnapshot.update({
          where: { id: snapshotId },
          data: { status: 'expired' },
        })
      } catch {}
      return { ...snapshot, status: 'expired' }
    }

    const newStatus = decision === 'rejected' ? 'rejected'
      : modifiedArgs ? 'modified'
      : 'approved'

    const updateData: Record<string, unknown> = {
      status: newStatus,
      decidedAt: new Date(),
      decisionBy: userId || 'system',
    }
    if (modifiedArgs) {
      updateData.modifiedArgs = JSON.stringify(modifiedArgs)
    }

    try {
      await db.approvalSnapshot.update({
        where: { id: snapshotId },
        data: updateData as Record<string, unknown>,
      })
    } catch {}

    // MEDIUM 级别批准后更新会话缓存，HIGH/CRITICAL 每次都审
    if (decision === 'approved' && snapshot.conversationId && snapshot.approvalLevel === ApprovalLevel.MEDIUM) {
      this.markSessionApproved(snapshot.conversationId, snapshot.pendingToolCall.name)
    }

    logger.info('HITL 审批决定', {
      snapshotId,
      decision: newStatus,
      toolName: snapshot.pendingToolCall.name,
    })

    return { ...snapshot, status: newStatus as HITLStatus, modifiedArgs, decidedAt: new Date(), decisionBy: userId }
  }

  /**
   * 解析快照中的对话消息
   */
  parseChatMessages(snapshot: HITLSnapshot): ChatMessage[] {
    if (typeof snapshot.chatMessages === 'string') {
      try {
        return JSON.parse(snapshot.chatMessages)
      } catch {
        return []
      }
    }
    return (snapshot.chatMessages as unknown as ChatMessage[]) || []
  }

  /**
   * 获取有效审批规则的工具名列表（用于前端展示审批配置）
   */
  getApprovalToolMap(): Record<string, ApprovalLevel> {
    const map: Record<string, ApprovalLevel> = {}
    for (const rule of this.rules) {
      map[rule.toolName] = rule.level
    }
    return map
  }
}

// ====================================================
// 单例
// ====================================================

const globalForHitl = globalThis as unknown as {
  __tagentHitlManager?: HITLManager
}
let hitlManager: HITLManager | null = globalForHitl.__tagentHitlManager ?? null

export function getHITLManager(): HITLManager {
  if (!hitlManager) {
    hitlManager = globalForHitl.__tagentHitlManager ?? new HITLManager()
    if (process.env.NODE_ENV !== 'production') {
      globalForHitl.__tagentHitlManager = hitlManager
    }
  }
  return hitlManager
}

export { HITLManager }
