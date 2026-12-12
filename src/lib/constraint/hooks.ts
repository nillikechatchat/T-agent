// ====================================================
// Hook 拦截器系统
// 借鉴 SCALE OS 的物理约束哲学，通过 Hook 机制在 Agent
// 运行的关键节点注入约束逻辑，替代对 LLM 的提示词自律依赖。
//
// 设计目标：
// 1. 在 action/tool/state 变更前后插入可插拔的拦截逻辑
// 2. 支持优先级排序，按优先级顺序执行
// 3. 任一 handler 返回 allow:false 则中止后续执行
// 4. 支持修改上下文、注入信息、给出拒绝原因
// 5. 同时支持同步和异步 handler
// 6. 浏览器端兼容（不依赖 async_hooks 等 Node.js 专有模块）
// ====================================================

import type { AgentRunState } from './fsm'

// Hook 类型
export type HookType =
  | 'pre-action' // action 执行前
  | 'post-action' // action 执行后
  | 'pre-tool' // 工具调用前
  | 'post-tool' // 工具调用后
  | 'on-error' // 发生错误时
  | 'on-state-change' // 状态变更时
  | 'on-message' // 产生消息时

// Hook 上下文
export interface HookContext {
  agentId: string
  runId: string
  state: AgentRunState
  action?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: unknown
  error?: string
  timestamp: number
  tokensUsed?: number
  claimedToolCall?: string
  claimedResult?: string
  taskComplete?: boolean
  responseLength?: number
  scopeTags?: string[]
}

// Hook 处理结果
export interface HookResult {
  // 是否允许继续执行；false 则中止后续 handler 与目标动作
  allow: boolean
  // 对上下文的局部修改，会合并进后续 handler 与目标动作
  modify?: Partial<HookContext>
  // 注入到上下文的信息（如提示、警告）
  inject?: string
  // 拒绝原因（allow:false 时填写）
  reason?: string
}

// Hook 处理函数
// 支持同步和异步：可返回 void（放行）、HookResult 或 Promise<HookResult | void>
export type HookHandler = (
  ctx: HookContext
) => Promise<HookResult | void> | HookResult | void

// 已注册的 Hook 条目
interface HookEntry {
  id: string
  type: HookType
  handler: HookHandler
  priority: number
}

// Hook 注册表
// 管理所有 Hook 的注册、注销与按优先级执行
export class HookRegistry {
  private entries: HookEntry[] = []
  private idCounter = 0

  // 注册 Hook
  // priority 数字越小越先执行，默认 100
  // 返回 Hook ID，可用于注销
  register(type: HookType, handler: HookHandler, priority = 100): string {
    const id = `hook-${++this.idCounter}-${Date.now().toString(36)}`
    this.entries.push({ id, type, handler, priority })
    // 按 priority 升序排序，保证执行顺序稳定
    this.entries.sort((a, b) => a.priority - b.priority)
    return id
  }

  // 注销 Hook
  // 返回是否成功注销
  unregister(id: string): boolean {
    const before = this.entries.length
    this.entries = this.entries.filter((e) => e.id !== id)
    return this.entries.length < before
  }

  // 执行指定类型的所有 Hook
  // 按 priority 升序执行，任一 handler 返回 allow:false 则中止
  // 后续 handler 不再执行，返回聚合结果（含被修改的上下文与拒绝原因）
  async execute(type: HookType, ctx: HookContext): Promise<HookResult> {
    let currentCtx: HookContext = { ...ctx }
    const matched = this.entries.filter((e) => e.type === type)

    for (const entry of matched) {
      // 同时兼容同步与异步 handler
      const ret = await entry.handler(currentCtx)
      if (!ret) {
        // 返回 void，视为放行，继续下一个
        continue
      }

      // 合并 handler 对上下文的修改
      if (ret.modify) {
        currentCtx = { ...currentCtx, ...ret.modify }
      }

      if (ret.allow === false) {
        // 拒绝，中止后续 handler
        return {
          allow: false,
          modify: currentCtx,
          inject: ret.inject,
          reason: ret.reason,
        }
      }
    }

    // 全部放行，返回最终（可能被修改的）上下文
    return { allow: true, modify: currentCtx }
  }

  // 获取指定类型（或全部）的 Hook 数量
  count(type?: HookType): number {
    if (type) return this.entries.filter((e) => e.type === type).length
    return this.entries.length
  }

  // 清空所有 Hook
  clear(): void {
    this.entries = []
  }
}
