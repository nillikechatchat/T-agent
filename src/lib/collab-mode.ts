// ====================================================
// 人机协作模式引擎
// 控制 Agent 自主程度：逐步确认 / 异常介入 / 事后审计
// ====================================================

import { db } from '@/lib/db'
import { logger } from '@/lib/logger'

// ====================================================
// 类型定义
// ====================================================

export type CollabMode = 'confirm_each' | 'on_exception' | 'post_audit'

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

export interface AgentAction {
  toolName: string
  args: Record<string, unknown>
  agentId: string
  isReadOnly?: boolean
}

export interface ConfirmationRequest {
  id: string
  agentId: string
  toolName: string
  toolArgs: Record<string, unknown>
  riskLevel: RiskLevel
  description: string
  requestedAt: number
  expiresAt: number
}

export interface ConfirmationResult {
  approved: boolean
  reason?: string
}

// ====================================================
// 风险等级判断
// ====================================================

const HIGH_RISK_TOOLS = new Set(['shell', 'file_write', 'file_delete', 'deploy', 'database'])
const MEDIUM_RISK_TOOLS = new Set(['file_read', 'web_fetch', 'mcp_call', 'subagent'])
const READ_ONLY_TOOLS = new Set(['search', 'memory_read', 'knowledge_search'])

function assessRisk(action: AgentAction): RiskLevel {
  if (READ_ONLY_TOOLS.has(action.toolName)) return 'low'
  if (HIGH_RISK_TOOLS.has(action.toolName)) {
    // shell 命令中 rm/dd 等高危操作标记为 critical
    if (action.toolName === 'shell') {
      const cmd = String(action.args.command || '')
      if (/\brm\s+-rf?\b|\bdd\b|\bmkfs\b/.test(cmd)) return 'critical'
    }
    return 'high'
  }
  if (MEDIUM_RISK_TOOLS.has(action.toolName)) return 'medium'
  return 'low'
}

function describeAction(action: AgentAction): string {
  const mainKey = ['query', 'command', 'path', 'url', 'content', 'code'].find(
    (k) => k in action.args && typeof action.args[k] === 'string'
  )
  if (mainKey) {
    const val = String(action.args[mainKey])
    return `${action.toolName}: ${val.length > 80 ? val.slice(0, 80) + '...' : val}`
  }
  return action.toolName
}

// ====================================================
// 核心 API
// ====================================================

export async function getCollabMode(agentId: string): Promise<CollabMode> {
  const config = await db.collabModeConfig.findUnique({ where: { agentId } })
  return (config?.mode as CollabMode) || 'on_exception'
}

export async function setCollabMode(agentId: string, mode: CollabMode): Promise<void> {
  await db.collabModeConfig.upsert({
    where: { agentId },
    create: { agentId, mode },
    update: { mode },
  })
  logger.info('协作模式已更新', { agentId, mode })
}

export async function shouldConfirm(agentId: string, action: AgentAction): Promise<boolean> {
  const mode = await getCollabMode(agentId)

  switch (mode) {
    case 'confirm_each':
      return !action.isReadOnly
    case 'on_exception': {
      const risk = assessRisk(action)
      return risk === 'high' || risk === 'critical'
    }
    case 'post_audit':
      return false
  }
}

// 待确认请求存储（内存级，进程重启后清除）
const pendingRequests = new Map<string, ConfirmationRequest>()
const pendingResolvers = new Map<string, { resolve: (r: ConfirmationResult) => void; timer: ReturnType<typeof setTimeout> }>()

export function getPendingRequest(id: string): ConfirmationRequest | undefined {
  return pendingRequests.get(id)
}

export function listPendingRequests(agentId?: string): ConfirmationRequest[] {
  const now = Date.now()
  const requests = Array.from(pendingRequests.values()).filter((r) => r.expiresAt > now)
  if (agentId) return requests.filter((r) => r.agentId === agentId)
  return requests
}

export async function requestConfirmation(agentId: string, action: AgentAction): Promise<ConfirmationResult> {
  const risk = assessRisk(action)
  const id = `conf_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  const timeout = await getConfirmationTimeout(agentId)

  const request: ConfirmationRequest = {
    id,
    agentId,
    toolName: action.toolName,
    toolArgs: action.args,
    riskLevel: risk,
    description: describeAction(action),
    requestedAt: Date.now(),
    expiresAt: Date.now() + timeout * 1000,
  }

  pendingRequests.set(id, request)

  logger.info('请求用户确认', { id, agentId, tool: action.toolName, risk, timeout })

  return new Promise<ConfirmationResult>((resolve) => {
    const timer = setTimeout(() => {
      pendingRequests.delete(id)
      pendingResolvers.delete(id)
      logger.warn('确认超时，自动拒绝', { id, agentId, tool: action.toolName })
      resolve({ approved: false, reason: 'timeout' })
    }, timeout * 1000)

    pendingResolvers.set(id, { resolve, timer })
  })
}

export function confirmAction(id: string): boolean {
  const entry = pendingResolvers.get(id)
  if (!entry) return false
  clearTimeout(entry.timer)
  pendingResolvers.delete(id)
  pendingRequests.delete(id)
  entry.resolve({ approved: true })
  logger.info('用户确认操作', { id })
  return true
}

export function rejectAction(id: string): boolean {
  const entry = pendingResolvers.get(id)
  if (!entry) return false
  clearTimeout(entry.timer)
  pendingResolvers.delete(id)
  pendingRequests.delete(id)
  entry.resolve({ approved: false, reason: 'user_rejected' })
  logger.info('用户拒绝操作', { id })
  return true
}

// ====================================================
// 辅助函数
// ====================================================

async function getConfirmationTimeout(agentId: string): Promise<number> {
  const config = await db.collabModeConfig.findUnique({ where: { agentId } })
  return config?.timeout ?? 300
}
