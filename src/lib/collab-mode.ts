// ====================================================
// 人机协作模式引擎
// 控制 Agent 自主程度：逐步确认 / 异常介入 / 事后审计
// ====================================================

import { db } from '@/lib/db'
import { logger } from '@/lib/logger'
import {
  isChatAuthorizationMode,
  type ChatAuthorizationMode,
} from '@/lib/chat-execution-policy'

// ====================================================
// 类型定义
// ====================================================

export type CollabMode = ChatAuthorizationMode

export type RiskLevel = 'low' | 'medium' | 'high' | 'critical'

export interface AgentAction {
  toolName: string
  args: Record<string, unknown>
  agentId: string
  isReadOnly?: boolean
}

// ====================================================
// 风险等级判断
// ====================================================

const HIGH_RISK_TOOLS = new Set([
  'shell', 'write_file', 'delete_file', 'execute_command',
  'database_execute', 'git_push', 'deploy',
])
const MEDIUM_RISK_TOOLS = new Set([
  'web_fetch', 'memory_save', 'database_query', 'git_commit',
  'create_subagent', 'execute_workflow',
])
const READ_ONLY_TOOLS = new Set([
  'read_file', 'list_files', 'search', 'memory_search',
  'knowledge_search', 'web_search', 'list_a2a_peers',
])

function assessRisk(action: AgentAction): RiskLevel {
  if (READ_ONLY_TOOLS.has(action.toolName)) return 'low'
  if (HIGH_RISK_TOOLS.has(action.toolName)) {
    // shell 命令中 rm/dd 等高危操作标记为 critical
    if (action.toolName === 'shell' || action.toolName === 'execute_command') {
      const cmd = String(action.args.command || '')
      if (/\brm\s+-rf?\b|\bdd\b|\bmkfs\b/.test(cmd)) return 'critical'
    }
    return 'high'
  }
  if (MEDIUM_RISK_TOOLS.has(action.toolName)) return 'medium'
  return 'low'
}

// ====================================================
// 核心 API
// ====================================================

export async function getCollabMode(agentId: string): Promise<CollabMode> {
  const config = await db.collabModeConfig.findUnique({ where: { agentId } })
  return isChatAuthorizationMode(config?.mode) ? config.mode : 'on_exception'
}

export async function setCollabMode(agentId: string, mode: CollabMode): Promise<void> {
  await db.collabModeConfig.upsert({
    where: { agentId },
    create: { agentId, mode },
    update: { mode },
  })
  logger.info('协作模式已更新', { agentId, mode })
}

export function shouldConfirmForMode(mode: CollabMode, action: AgentAction): boolean {
  switch (mode) {
    case 'confirm_each':
      return !action.isReadOnly
    case 'on_exception': {
      const risk = assessRisk(action)
      return risk === 'high' || risk === 'critical'
    }
    case 'post_audit':
    case 'full_access':
      return false
  }
}

export async function shouldConfirm(
  agentId: string,
  action: AgentAction,
  modeOverride?: CollabMode
): Promise<boolean> {
  const mode = modeOverride ?? await getCollabMode(agentId)
  return shouldConfirmForMode(mode, action)
}

// 审批统一由 HITL 快照持久化与恢复；此处仅保留策略评估，避免出现第二套
// 进程内、无法跨重启恢复且未接入聊天界面的确认状态。
