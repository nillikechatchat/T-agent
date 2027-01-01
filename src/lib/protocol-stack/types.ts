// 协议栈与路由类型定义

// A2A Agent Card
export interface AgentCardData {
  name: string
  description: string
  version: string
  url: string
  skills: AgentSkill[]
  capabilities: string[]
  authType: 'none' | 'api_key' | 'oauth2'
  authConfig: Record<string, unknown>
}

export interface AgentSkill {
  id: string
  name: string
  description: string
  inputSchema?: Record<string, unknown>
  outputSchema?: Record<string, unknown>
}

// Model Provider
export const PROVIDER_TYPES = ['openai', 'anthropic', 'google', 'custom'] as const
export type ProviderType = (typeof PROVIDER_TYPES)[number]

export interface ModelProviderData {
  name: string
  type: ProviderType
  baseUrl: string
  apiKey: string
  models: ModelInfo[]
}

export interface ModelInfo {
  id: string
  name: string
  maxTokens: number
  inputPricePer1k: number  // USD per 1k tokens
  outputPricePer1k: number // USD per 1k tokens
}

// Model Route
export const TASK_TYPES = ['general', 'code', 'research', 'creative', 'analysis'] as const
export type TaskType = (typeof TASK_TYPES)[number]

export interface ModelRouteData {
  name: string
  taskType: TaskType
  providerId: string
  modelName: string
  priority: number
  maxTokens: number
  temperature: number
}

// Model Call
export interface ModelCallResult {
  providerId: string
  modelName: string
  taskType: TaskType
  inputTokens: number
  outputTokens: number
  costUsd: number
  latencyMs: number
  success: boolean
  errorMessage?: string
}

// Audit Log
export const AUDIT_ACTIONS = [
  'agent.create', 'agent.update', 'agent.delete',
  'tool.call', 'model.call',
  'evolution.publish', 'evolution.rollback',
  'card.publish', 'card.update',
  'provider.add', 'provider.update', 'provider.delete',
  'route.add', 'route.update', 'route.delete',
  // 认证与账号安全
  'auth.login.success', 'auth.login.failed', 'auth.login.rate_limited', 'auth.login.locked',
  'auth.logout', 'auth.otp.enabled', 'auth.otp.disabled', 'auth.otp.failed',
  'auth.recovery.used', 'auth.password.changed',
  'account.api_token_created', 'account.api_token_revoked',
  // 用户与权限管理
  'user.create', 'user.update', 'user.delete',
  // 计费与支付
  'billing.plan_changed', 'billing.trial_started', 'billing.subscription_canceled', 'billing.subscription_reactivated', 'billing.portal_opened', 'billing.promo_created', 'billing.promo_updated', 'billing.promo_redeemed', 'billing.invite_updated', 'payment.status_changed', 'invoice.requested', 'invoice.status_changed',
  // 数据保护
  'backup.create', 'backup.restore', 'backup.delete', 'backup.download',
  // 系统
  'system.update',
] as const
export type AuditAction = (typeof AUDIT_ACTIONS)[number]

export interface AuditLogData {
  agentId?: string
  userId?: string
  action: AuditAction
  resource?: string
  details?: Record<string, unknown>
  ipAddress?: string
  userAgent?: string
}

// Validation functions
export function parseAgentCardData(value: unknown): AgentCardData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.name !== 'string' || record.name.length === 0) return null
  if (typeof record.description !== 'string') return null
  if (typeof record.version !== 'string') return null
  if (!['none', 'api_key', 'oauth2'].includes(record.authType as string)) return null
  return {
    name: record.name,
    description: record.description || '',
    version: record.version || '1.0.0',
    url: typeof record.url === 'string' ? record.url : '',
    skills: Array.isArray(record.skills) ? record.skills as AgentSkill[] : [],
    capabilities: Array.isArray(record.capabilities) ? record.capabilities as string[] : [],
    authType: record.authType as 'none' | 'api_key' | 'oauth2',
    authConfig: typeof record.authConfig === 'object' ? record.authConfig as Record<string, unknown> : {},
  }
}

export function parseModelProviderData(value: unknown): ModelProviderData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.name !== 'string' || record.name.length === 0) return null
  if (!PROVIDER_TYPES.includes(record.type as ProviderType)) return null
  return {
    name: record.name,
    type: record.type as ProviderType,
    baseUrl: typeof record.baseUrl === 'string' ? record.baseUrl : '',
    apiKey: typeof record.apiKey === 'string' ? record.apiKey : '',
    models: Array.isArray(record.models) ? record.models as ModelInfo[] : [],
  }
}

export function parseModelRouteData(value: unknown): ModelRouteData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  if (typeof record.name !== 'string' || record.name.length === 0) return null
  if (!TASK_TYPES.includes(record.taskType as TaskType)) return null
  if (typeof record.providerId !== 'string' || record.providerId.length === 0) return null
  if (typeof record.modelName !== 'string' || record.modelName.length === 0) return null
  return {
    name: record.name,
    taskType: record.taskType as TaskType,
    providerId: record.providerId,
    modelName: record.modelName,
    priority: typeof record.priority === 'number' ? record.priority : 0,
    maxTokens: typeof record.maxTokens === 'number' ? record.maxTokens : 4096,
    temperature: typeof record.temperature === 'number' ? record.temperature : 0.7,
  }
}
