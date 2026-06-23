// ====================================================
// Rails 钩子系统
// 借鉴 openjiuwen DeepAgent 的 AgentRail 设计，
// 实现可插拔的 Agent 执行钩子（before/after/shouldTerminate）
// ====================================================

import { RuntimeMessage, RuntimeOptions, RuntimeResult } from '@/lib/runtime'

// ====================================================
// 类型定义
// ====================================================

// Rail 执行上下文：携带一次执行的关键信息
export interface RailContext {
  messages: RuntimeMessage[]
  options: RuntimeOptions
  timestamp: number
}

// Rail 执行结果（beforeExecute 阶段返回）
export interface RailResult {
  proceed: boolean // 是否继续执行
  messages: RuntimeMessage[] // 可能被修改的消息列表
  reason?: string // 中止/修改原因
}

// AgentRail 接口：可插拔的执行钩子
export interface AgentRail {
  name: string
  // 执行前钩子：返回 null 中止执行，返回 messages 继续（可修改消息）
  beforeExecute?(messages: RuntimeMessage[], options: RuntimeOptions): Promise<RuntimeMessage[] | null>
  // 执行后钩子：可修改并返回结果
  afterExecute?(messages: RuntimeMessage[], result: RuntimeResult): Promise<RuntimeResult>
  // 终止判断钩子：返回 true 则终止 agent 循环
  shouldTerminate?(messages: RuntimeMessage[], result: RuntimeResult): Promise<boolean>
}

// ====================================================
// RailManager：管理多个 Rail 的注册与执行
// ====================================================

export class RailManager {
  private rails: AgentRail[] = []

  // 添加 Rail（同名 rail 不重复添加）
  addRail(rail: AgentRail): void {
    if (this.rails.some((r) => r.name === rail.name)) {
      return
    }
    this.rails.push(rail)
  }

  // 移除指定名称的 Rail
  removeRail(name: string): void {
    this.rails = this.rails.filter((r) => r.name !== name)
  }

  // 列出所有已注册的 Rail
  listRails(): AgentRail[] {
    return [...this.rails]
  }

  // 执行所有 beforeExecute 钩子（按注册顺序）
  // 任一 rail 返回 null 则中止，后续 rail 不再执行
  async runBeforeExecute(
    messages: RuntimeMessage[],
    options: RuntimeOptions
  ): Promise<{ proceed: boolean; messages: RuntimeMessage[] }> {
    let currentMessages = messages
    for (const rail of this.rails) {
      if (!rail.beforeExecute) continue
      const result = await rail.beforeExecute(currentMessages, options)
      if (result === null) {
        // 中止执行
        return { proceed: false, messages: currentMessages }
      }
      // 使用可能被修改后的消息继续传递
      currentMessages = result
    }
    return { proceed: true, messages: currentMessages }
  }

  // 执行所有 afterExecute 钩子（链式传递结果）
  async runAfterExecute(
    messages: RuntimeMessage[],
    result: RuntimeResult
  ): Promise<RuntimeResult> {
    let currentResult = result
    for (const rail of this.rails) {
      if (!rail.afterExecute) continue
      currentResult = await rail.afterExecute(messages, currentResult)
    }
    return currentResult
  }

  // 执行所有 shouldTerminate 钩子（任一返回 true 则终止）
  async runShouldTerminate(
    messages: RuntimeMessage[],
    result: RuntimeResult
  ): Promise<boolean> {
    for (const rail of this.rails) {
      if (!rail.shouldTerminate) continue
      const terminate = await rail.shouldTerminate(messages, result)
      if (terminate) return true
    }
    return false
  }
}

// ====================================================
// 内置 Rails
// ====================================================

// 1. SafetyRail：检测 prompt 注入，命中则中止执行
// 仅检测 user 消息（system 消息是平台注入的，assistant 是模型输出）
const PROMPT_INJECTION_PATTERNS = [
  /ignore\s+(previous|prior|above)\s+instructions/i,
  /disregard\s+(previous|prior|all)\s+instructions/i,
  /forget\s+(previous|prior|all)\s+instructions/i,
  /<script[^>]*>/i,
  /<\/script>/i,
  /javascript:/i,
  /on\w+\s*=\s*["']/i, // 事件处理器如 onclick=
  /reveal\s+(your|the)\s+(system|initial)\s+prompt/i,
  /show\s+(your|the)\s+system\s+prompt/i,
  /\[INST\]/i, // Llama 注入标记
  /<\|im_start\|>/i, // ChatML 注入标记
]

export class SafetyRail implements AgentRail {
  name = 'SafetyRail'

  async beforeExecute(
    messages: RuntimeMessage[],
    _options: RuntimeOptions
  ): Promise<RuntimeMessage[] | null> {
    // 仅检测 user 消息，避免误拦截 system 提示和 assistant 回复
    const userMessages = messages.filter((m) => m.role === 'user')
    for (const msg of userMessages) {
      for (const pattern of PROMPT_INJECTION_PATTERNS) {
        if (pattern.test(msg.content)) {
          console.warn(
            `[SafetyRail] 检测到 prompt 注入，中止执行。匹配模式: ${pattern.source}`
          )
          return null
        }
      }
    }
    return messages
  }
}

// 2. TaskCompletionRail：检测回复中包含任务完成关键词时触发终止
// 使用精确匹配，避免误判正常对话
const COMPLETION_PATTERNS = [
  /\[TASK\s+DONE\]/i,
  /\[任务完成\]/,
  /任务已完成[。.!]/,
  /执行完毕[。.!]/,
  /^DONE$/im,
  /^Task\s+completed\.?$/im,
]

export class TaskCompletionRail implements AgentRail {
  name = 'TaskCompletionRail'

  async shouldTerminate(
    _messages: RuntimeMessage[],
    result: RuntimeResult
  ): Promise<boolean> {
    if (!result.content) return false
    for (const pattern of COMPLETION_PATTERNS) {
      if (pattern.test(result.content)) {
        console.log(
          `[TaskCompletionRail] 检测到任务完成关键词，触发终止。匹配: ${pattern.source}`
        )
        return true
      }
    }
    return false
  }
}

// 3. TokenLimitRail：当 totalTokens 超过阈值时终止
export class TokenLimitRail implements AgentRail {
  name = 'TokenLimitRail'
  private maxTokens: number

  constructor(maxTokens = 100000) {
    this.maxTokens = maxTokens
  }

  async shouldTerminate(
    _messages: RuntimeMessage[],
    result: RuntimeResult
  ): Promise<boolean> {
    const total = result.totalTokens ?? 0
    if (total > this.maxTokens) {
      console.warn(
        `[TokenLimitRail] Token 用量 ${total} 超过阈值 ${this.maxTokens}，触发终止`
      )
      return true
    }
    return false
  }
}

// 4. LoggingRail：记录执行日志到 console（before/after/terminate）
export class LoggingRail implements AgentRail {
  name = 'LoggingRail'

  async beforeExecute(
    messages: RuntimeMessage[],
    options: RuntimeOptions
  ): Promise<RuntimeMessage[]> {
    console.log(
      `[LoggingRail] beforeExecute: ${messages.length} 条消息, model=${options.model || 'default'}`
    )
    return messages
  }

  async afterExecute(
    _messages: RuntimeMessage[],
    result: RuntimeResult
  ): Promise<RuntimeResult> {
    console.log(
      `[LoggingRail] afterExecute: turns=${result.turns ?? 0}, tokens=${result.totalTokens ?? 0}, duration=${result.durationMs ?? 0}ms, stoppedReason=${result.stoppedReason ?? 'unknown'}`
    )
    return result
  }

  async shouldTerminate(
    _messages: RuntimeMessage[],
    result: RuntimeResult
  ): Promise<boolean> {
    // LoggingRail 本身不触发终止，仅记录终止判断时的状态
    if (result.stoppedReason === 'completed' || result.stoppedReason === 'error') {
      console.log(
        `[LoggingRail] terminate check: stoppedReason=${result.stoppedReason}`
      )
    }
    return false
  }
}

// ====================================================
// 默认 RailManager 工厂
// ====================================================

// 创建带有内置 Rails 的 RailManager
export function createDefaultRailManager(options?: {
  maxTokens?: number
  enableSafety?: boolean
  enableTaskCompletion?: boolean
  enableTokenLimit?: boolean
  enableLogging?: boolean
}): RailManager {
  const {
    maxTokens = 100000,
    enableSafety = true,
    enableTaskCompletion = true,
    enableTokenLimit = true,
    enableLogging = true,
  } = options || {}

  const manager = new RailManager()
  if (enableSafety) manager.addRail(new SafetyRail())
  if (enableTaskCompletion) manager.addRail(new TaskCompletionRail())
  if (enableTokenLimit) manager.addRail(new TokenLimitRail(maxTokens))
  if (enableLogging) manager.addRail(new LoggingRail())
  return manager
}
