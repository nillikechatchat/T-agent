// ====================================================
// 多租户支持模块
//
// ⚠️ 状态：脚手架，尚未接入。
// 当前版本不实现多租户：
//   - prisma/schema.prisma 中没有任何 tenantId 字段
//   - createTenantMiddleware() 未在 src/lib/db.ts 中安装
//   - runWithTenant() / extractTenantId() / checkTenantQuota() 没有调用方
// 实际的数据隔离由 createdBy（用户可见范围）与 agentId（智能体内部数据）完成。
//
// 若要启用多租户，需要：补 tenantId 字段 → 数据迁移 → 在 db.ts 安装中间件
//   → 在请求入口注入租户上下文 → 为配额检查接入调用点。
// ====================================================
//
// 架构设计：
// 1. 共享数据库 + tenantId 字段隔离（行级隔离）
// 2. 通过 AsyncLocalStorage 传递租户上下文
// 3. Prisma middleware 自动注入 tenantId 过滤条件
// 4. 租户管理 API（创建/切换/配置）
//
// 使用方式：
// - 单租户模式（默认）：所有数据属于 default 租户
// - 多租户模式：通过 X-Tenant-ID header 或用户绑定租户切换
// ====================================================

import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('tenant')

// 租户上下文
export interface TenantContext {
  tenantId: string
  tenantName?: string
  // 租户配置（限流/配额等）
  config?: {
    maxAgents?: number
    maxConversations?: number
    rateLimitMultiplier?: number
  }
}

// 默认租户（单租户模式使用）
export const DEFAULT_TENANT_ID = 'default'

// ====================================================
// 服务端专用的 AsyncLocalStorage（浏览器端降级为 null）
// 使用动态 require 绕过 Turbopack 静态分析，避免浏览器端构建失败
// ====================================================
type AsyncLocalStorageLike<T> = {
  run: <R>(store: T, callback: () => R) => R
  getStore: () => T | undefined
}

let tenantContextStorage: AsyncLocalStorageLike<TenantContext> | null = null

if (typeof window === 'undefined') {
  // 仅服务端加载 async_hooks（Node.js 内置模块）
  try {
    const asyncHooksModule = (new Function('return require')())('async_hooks')
    tenantContextStorage = new asyncHooksModule.AsyncLocalStorage()
  } catch {
    // 加载失败时降级为无上下文模式
  }
}

// 在租户上下文中执行
export function runWithTenant<T>(context: TenantContext, fn: () => T): T {
  if (tenantContextStorage) {
    return tenantContextStorage.run(context, fn)
  }
  // 浏览器端降级：直接执行
  return fn()
}

// 获取当前租户上下文
export function getTenantContext(): TenantContext | undefined {
  return tenantContextStorage?.getStore()
}

// 获取当前租户 ID（无上下文时返回默认租户）
export function getCurrentTenantId(): string {
  return tenantContextStorage?.getStore()?.tenantId || DEFAULT_TENANT_ID
}

// 是否启用多租户模式
export function isMultiTenantEnabled(): boolean {
  return process.env.MULTI_TENANT_ENABLED === 'true'
}

// ====================================================
// Prisma 多租户中间件
// 自动为查询注入 tenantId 过滤条件
// ====================================================

// 需要租户隔离的模型
const TENANT_SCOPED_MODELS = new Set([
  'Agent',
  'Conversation',
  'Task',
  'Workflow',
  'GroupConversation',
  'Skill',
  'McpServer',
  'ToolGuardRule',
  'TaskLoop',
])

// 安装 Prisma 中间件（在 db.ts 中调用）
export function createTenantMiddleware() {
  return async (params: { model?: string; action: string; args?: Record<string, unknown>; dataPath?: string[] }, next: (params: unknown) => Promise<unknown>) => {
    // 未启用多租户或非租户隔离模型，直接放行
    if (!isMultiTenantEnabled() || !params.model || !TENANT_SCOPED_MODELS.has(params.model)) {
      return next(params)
    }

    const tenantId = getCurrentTenantId()

    // 为查询注入 tenantId 过滤
    if (params.action === 'findUnique' || params.action === 'findFirst') {
      if (params.args?.where) {
        params.args.where = { ...params.args.where as object, tenantId }
      }
    } else if (params.action === 'findMany') {
      if (params.args?.where) {
        params.args.where = { ...params.args.where as object, tenantId }
      } else {
        params.args = { ...params.args, where: { tenantId } }
      }
    } else if (params.action === 'create') {
      if (params.args?.data) {
        const data = params.args.data as Record<string, unknown>
        // 只在数据未显式设置 tenantId 时注入
        if (!data.tenantId) {
          data.tenantId = tenantId
        }
      }
    } else if (params.action === 'update' || params.action === 'updateMany') {
      if (params.args?.where) {
        params.args.where = { ...params.args.where as object, tenantId }
      }
    } else if (params.action === 'delete' || params.action === 'deleteMany') {
      if (params.args?.where) {
        params.args.where = { ...params.args.where as object, tenantId }
      }
    } else if (params.action === 'count') {
      if (params.args?.where) {
        params.args.where = { ...params.args.where as object, tenantId }
      } else {
        params.args = { ...params.args, where: { tenantId } }
      }
    }

    return next(params)
  }
}

// ====================================================
// 租户管理 API 工具
// ====================================================

// 从请求中提取租户 ID
export function extractTenantId(req: Request): string {
  // 1. X-Tenant-ID header
  const headerTenant = req.headers.get('x-tenant-id')
  if (headerTenant) return headerTenant

  // 2. 查询参数 ?tenantId=xxx
  const url = new URL(req.url)
  const queryTenant = url.searchParams.get('tenantId')
  if (queryTenant) return queryTenant

  // 3. 默认租户
  return DEFAULT_TENANT_ID
}

// 租户配额检查
export async function checkTenantQuota(
  tenantId: string,
  resource: 'agents' | 'conversations',
  currentCount: number
): Promise<{ allowed: boolean; limit?: number; message?: string }> {
  if (!isMultiTenantEnabled()) return { allowed: true }

  // 这里可以从数据库读取租户配置
  // 简化版：使用环境变量配置默认配额
  const limits: Record<string, number> = {
    agents: parseInt(process.env.TENANT_MAX_AGENTS || '50', 10),
    conversations: parseInt(process.env.TENANT_MAX_CONVERSATIONS || '1000', 10),
  }

  const limit = limits[resource]
  if (currentCount >= limit) {
    logger.warn('租户配额超限', { tenantId, resource, currentCount, limit })
    return {
      allowed: false,
      limit,
      message: `${resource} 数量已达上限 ${limit}，请联系管理员升级配额`,
    }
  }

  return { allowed: true, limit }
}
