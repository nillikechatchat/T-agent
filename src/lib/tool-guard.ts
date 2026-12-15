// ====================================================
// 工具安全拦截模块
// 借鉴 QwenPaw 的 ToolGuardMixin 设计，
// 实现可配置的工具调用安全规则（deny/approve/log/allow）
// ====================================================

import { db } from '@/lib/db'

// ====================================================
// 类型定义
// ====================================================

// 拦截动作类型
export type GuardAction = 'allow' | 'deny' | 'approve' | 'log'

// 工具安全规则
export interface ToolGuardRule {
  id: string
  name: string
  toolName: string // 匹配的工具名（支持通配符 *）
  pattern: string // 参数匹配正则表达式
  action: GuardAction
  reason: string // 拦截原因
  enabled: boolean
  priority: number // 优先级（数字越小越先匹配）
}

// 拦截结果
export interface GuardResult {
  action: GuardAction
  reason?: string
  ruleName?: string
}

// DB 记录类型（与 Prisma ToolGuardRule 模型对应）
interface DbToolGuardRule {
  id: string
  name: string
  description: string
  toolName: string
  pattern: string
  action: string
  reason: string
  enabled: boolean
  priority: number
}

// ====================================================
// 内置默认规则（DB 为空时初始化）
// ====================================================

const DEFAULT_RULES: Omit<ToolGuardRule, 'id'>[] = [
  {
    name: 'deny-rm-rf-root',
    toolName: 'shell',
    pattern: 'rm\\s+-rf\\s+/',
    action: 'deny',
    reason: '禁止递归删除根目录',
    enabled: true,
    priority: 10,
  },
  {
    name: 'deny-curl-pipe-sh',
    toolName: 'shell',
    pattern: 'curl.*\\|\\s*sh',
    action: 'deny',
    reason: '禁止管道执行远程脚本',
    enabled: true,
    priority: 20,
  },
  {
    name: 'approve-write-env',
    toolName: 'file_write',
    pattern: '\\.env',
    action: 'approve',
    reason: '写入环境变量文件需审批',
    enabled: true,
    priority: 30,
  },
  {
    name: 'deny-read-passwd',
    toolName: 'file_read',
    pattern: '/etc/passwd|/etc/shadow',
    action: 'deny',
    reason: '禁止读取系统敏感文件',
    enabled: true,
    priority: 40,
  },
]

// ====================================================
// ToolGuard：工具安全拦截器
// ====================================================

interface CompiledToolGuardRule extends ToolGuardRule {
  toolRegex: RegExp | null
  argRegex: RegExp | null
}

function compileToolNameRegex(pattern: string): RegExp | null {
  if (pattern === '*') return null
  const regexStr = pattern
    .split('*')
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*')
  return new RegExp(`^${regexStr}$`)
}

function compileArgRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern)
  } catch {
    return null
  }
}

export class ToolGuard {
  private rules: CompiledToolGuardRule[] = []
  private loaded = false
  private loadPromise: Promise<void> | null = null

  // 从 DB 加载规则；若 DB 为空则初始化默认规则
  async loadRules(): Promise<void> {
    if (this.loadPromise) return this.loadPromise
    this.loadPromise = (async () => {
      const dbRules = await db.toolGuardRule.findMany({
        orderBy: { priority: 'asc' },
      })

      if (dbRules.length === 0) {
        // DB 为空，并行初始化默认规则
        await Promise.all(
          DEFAULT_RULES.map((rule) =>
            db.toolGuardRule.create({
              data: {
                name: rule.name,
                description: rule.reason, // 默认规则用 reason 作为 description
                toolName: rule.toolName,
                pattern: rule.pattern,
                action: rule.action,
                reason: rule.reason,
                enabled: rule.enabled,
                priority: rule.priority,
              },
            })
          )
        )
        // 重新查询已持久化的规则（拿到 DB 生成的 id）
        const fresh = await db.toolGuardRule.findMany({
          orderBy: { priority: 'asc' },
        })
        this.rules = fresh.map((r) => this.mapDbRule(r))
      } else {
        this.rules = dbRules.map((r) => this.mapDbRule(r))
      }
      this.loaded = true
    })().finally(() => {
      this.loadPromise = null
    })
    return this.loadPromise
  }

  // 映射 DB 记录到 ToolGuardRule
  private mapDbRule(r: DbToolGuardRule): CompiledToolGuardRule {
    return {
      id: r.id,
      name: r.name,
      toolName: r.toolName,
      pattern: r.pattern,
      action: r.action as GuardAction,
      reason: r.reason,
      enabled: r.enabled,
      priority: r.priority,
      toolRegex: compileToolNameRegex(r.toolName),
      argRegex: compileArgRegex(r.pattern),
    }
  }

  // 确保规则已加载
  private async ensureLoaded(): Promise<void> {
    if (!this.loaded) {
      await this.loadRules()
    }
  }

  // 检查工具调用是否允许
  // 按 priority 升序遍历启用的规则，返回第一个命中的规则结果
  async check(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<GuardResult> {
    await this.ensureLoaded()

    // 按 priority 升序遍历启用的规则
    const argsStr = JSON.stringify(args)

    for (const rule of this.rules) {
      if (!rule.enabled) continue
      if (rule.toolName !== '*' && rule.toolName !== toolName) {
        if (!rule.toolRegex || !rule.toolRegex.test(toolName)) continue
      }
      if (!rule.argRegex || !rule.argRegex.test(argsStr)) continue

      // 命中规则，返回拦截结果
      return {
        action: rule.action,
        reason: rule.reason,
        ruleName: rule.name,
      }
    }

    // 无规则命中，默认允许
    return { action: 'allow' }
  }

  // 添加规则（写入 DB）
  async addRule(rule: Omit<ToolGuardRule, 'id'>): Promise<void> {
    const created = await db.toolGuardRule.create({
      data: {
        name: rule.name,
        description: rule.reason,
        toolName: rule.toolName,
        pattern: rule.pattern,
        action: rule.action,
        reason: rule.reason,
        enabled: rule.enabled,
        priority: rule.priority,
      },
    })
    this.rules.push(this.mapDbRule(created))
    // 保持按 priority 排序
    this.rules.sort((a, b) => a.priority - b.priority)
  }

  // 移除规则（从 DB 删除）
  async removeRule(id: string): Promise<void> {
    await db.toolGuardRule.delete({ where: { id } })
    this.rules = this.rules.filter((r) => r.id !== id)
  }

  // 通配符匹配工具名（支持 *）
  // 例如：'*' 匹配所有，'shell*' 匹配 'shell'、'shell_exec'
  matchToolName(pattern: string, toolName: string): boolean {
    if (pattern === '*') return true
    if (pattern === toolName) return true
    // 将通配符转为正则：* → .*，其他字符转义
    const regexStr = pattern
      .split('*')
      .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')
    return new RegExp(`^${regexStr}$`).test(toolName)
  }

  // 正则匹配参数（对 JSON.stringify(args) 进行正则匹配）
  matchArgs(pattern: string, args: Record<string, unknown>): boolean {
    try {
      const argsStr = JSON.stringify(args)
      const regex = new RegExp(pattern)
      return regex.test(argsStr)
    } catch {
      // 正则表达式无效，视为不匹配
      return false
    }
  }

  // 获取当前规则列表（按 priority 排序）
  getRules(): ToolGuardRule[] {
    return [...this.rules].sort((a, b) => a.priority - b.priority)
  }
}

// ====================================================
// 默认 ToolGuard 单例
// ====================================================

const globalForToolGuard = globalThis as unknown as {
  __tagentDefaultToolGuard?: ToolGuard
}

// 获取默认 ToolGuard 实例（单例，首次调用时自动加载规则）
export async function getDefaultToolGuard(): Promise<ToolGuard> {
  if (!globalForToolGuard.__tagentDefaultToolGuard) {
    const guard = new ToolGuard()
    await guard.loadRules()
    globalForToolGuard.__tagentDefaultToolGuard = guard
  }
  return globalForToolGuard.__tagentDefaultToolGuard
}
