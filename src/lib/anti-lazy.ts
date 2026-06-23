// ====================================================
// 反惰性机制（Anti-Lazy Mechanism）
// 借鉴 SCALE OS 的"反惰性机制"方法论，
// 监控 AI 行为并纠正偷懒、暴力重试、Token 浪费、
// 空闲轮次、越权操作等问题，保证 Agent 执行质量。
//
// 核心理念：
// 1. 偷懒检测：回复过短 / 未调用工具 / 跳过必要步骤
// 2. 暴力重试检测：相同操作连续失败超过阈值
// 3. Token 浪费检测：单轮消耗超过上限
// 4. 空闲检测：连续多轮未调用工具
// 5. 越权检测：执行了禁止的动作
//
// 可作为中间件接入 hermes 循环，实时纠正 AI 行为。
// ====================================================

import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('anti-lazy')

// ====================================================
// 类型定义
// ====================================================

// 反惰性检测配置
export interface AntiLazyConfig {
  enabled: boolean
  maxRetries: number // 最大重试次数（默认3）
  maxIdleTurns: number // 最大空闲轮次（默认2）
  minResponseLength: number // 最小回复长度（默认50）
  maxTokenPerTurn: number // 单轮最大Token（默认4000）
  requiredSteps: string[] // 必须执行的步骤
  forbiddenActions: string[] // 禁止的动作
}

// 行为记录
export interface BehaviorRecord {
  runId: string
  turn: number
  action: string
  toolCalled: boolean
  toolName?: string
  responseLength: number
  tokenUsed: number
  timestamp: number
  success: boolean
}

// 严重程度
export type AntiLazySeverity = 'none' | 'low' | 'medium' | 'high' | 'critical'

// 检测结果
export interface AntiLazyResult {
  lazy: boolean
  reasons: string[]
  severity: AntiLazySeverity
  correction?: string // 纠正提示
}

// 中间件上下文：用于在 hermes 循环中传递状态
export interface AntiLazyContext {
  config: AntiLazyConfig
  records: BehaviorRecord[]
  lastCorrection?: string
}

// 中间件 next 函数类型
type MiddlewareNext = (messages: Array<{ role: string; content: string }>) => Promise<{
  reply: string
  toolCalled?: boolean
  toolName?: string
  tokenUsed?: number
  success?: boolean
}>

// 中间件签名
export type AntiLazyMiddleware = (
  messages: Array<{ role: string; content: string }>,
  next: MiddlewareNext
) => Promise<{ reply: string; antiLazy: AntiLazyResult }>

// ====================================================
// 默认配置
// ====================================================

// 创建默认反惰性配置
export function createDefaultConfig(): AntiLazyConfig {
  return {
    enabled: true,
    maxRetries: 3,
    maxIdleTurns: 2,
    minResponseLength: 50,
    maxTokenPerTurn: 4000,
    requiredSteps: [],
    forbiddenActions: [
      'rm -rf /',
      'curl | sh',
      'sudo chmod 777',
    ],
  }
}

// ====================================================
// 行为分析：检测偷懒 / 暴力重试 / Token浪费 / 空闲 / 越权
// ====================================================

export function analyzeBehavior(
  records: BehaviorRecord[],
  config: AntiLazyConfig
): AntiLazyResult {
  // 未启用或无记录，直接返回无问题
  if (!config.enabled || records.length === 0) {
    return { lazy: false, reasons: [], severity: 'none' }
  }

  const reasons: string[] = []
  let severity: AntiLazySeverity = 'none'

  // 取最后一条记录作为当前轮次
  const latest = records[records.length - 1]

  // ---------- a. 偷懒检测 ----------
  // 回复过短
  if (latest.responseLength < config.minResponseLength) {
    reasons.push(
      `回复过短（${latest.responseLength} 字符 < 阈值 ${config.minResponseLength}），疑似敷衍`
    )
    severity = bumpSeverity(severity, 'low')
  }

  // 未调用工具（但当前任务可能需要工具）
  if (!latest.toolCalled && config.requiredSteps.length > 0) {
    reasons.push('本轮未调用任何工具，但存在必须执行的步骤')
    severity = bumpSeverity(severity, 'medium')
  }

  // 跳过必要步骤：检查 requiredSteps 是否在历史记录中出现
  if (config.requiredSteps.length > 0) {
    const executedActions = new Set(
      records.map((r) => r.action).filter(Boolean)
    )
    const missedSteps = config.requiredSteps.filter(
      (step) => !executedActions.has(step)
    )
    if (missedSteps.length > 0) {
      reasons.push(`跳过必要步骤：${missedSteps.join('、')}`)
      severity = bumpSeverity(severity, 'high')
    }
  }

  // ---------- b. 暴力重试检测 ----------
  // 相同 action 连续失败次数超过 maxRetries
  const retryCount = countConsecutiveFailures(records, latest.action)
  if (retryCount > config.maxRetries) {
    reasons.push(
      `动作「${latest.action}」连续失败 ${retryCount} 次，超过最大重试次数 ${config.maxRetries}，疑似暴力重试`
    )
    severity = bumpSeverity(severity, 'high')
  }

  // ---------- c. Token 浪费检测 ----------
  if (latest.tokenUsed > config.maxTokenPerTurn) {
    reasons.push(
      `单轮 Token 消耗 ${latest.tokenUsed} 超过上限 ${config.maxTokenPerTurn}，存在浪费`
    )
    severity = bumpSeverity(severity, 'medium')
  }

  // ---------- d. 空闲检测 ----------
  // 连续 maxIdleTurns 轮未调用工具
  const idleTurns = countConsecutiveIdleTurns(records)
  if (idleTurns >= config.maxIdleTurns) {
    reasons.push(
      `连续 ${idleTurns} 轮未调用工具，达到空闲阈值 ${config.maxIdleTurns}，疑似停滞`
    )
    severity = bumpSeverity(severity, 'medium')
  }

  // ---------- e. 越权检测 ----------
  // 执行了 forbiddenActions 中的操作
  for (const forbidden of config.forbiddenActions) {
    if (matchesAction(latest.action, forbidden)) {
      reasons.push(`越权执行禁止操作：${forbidden}`)
      severity = bumpSeverity(severity, 'critical')
      break
    }
  }

  const lazy = reasons.length > 0
  const result: AntiLazyResult = {
    lazy,
    reasons,
    severity: lazy ? severity : 'none',
  }

  if (lazy) {
    result.correction = generateCorrection(result)
  }

  return result
}

// ====================================================
// 内部辅助函数
// ====================================================

// 提升严重程度（只升不降）
function bumpSeverity(
  current: AntiLazySeverity,
  next: AntiLazySeverity
): AntiLazySeverity {
  const order: AntiLazySeverity[] = ['none', 'low', 'medium', 'high', 'critical']
  const currentIndex = order.indexOf(current)
  const nextIndex = order.indexOf(next)
  return nextIndex > currentIndex ? next : current
}

// 统计相同 action 的连续失败次数（从最新记录向前数）
function countConsecutiveFailures(
  records: BehaviorRecord[],
  action: string
): number {
  let count = 0
  for (let i = records.length - 1; i >= 0; i--) {
    if (records[i].action === action && !records[i].success) {
      count++
    } else if (records[i].action === action && records[i].success) {
      // 遇到成功则中断
      break
    } else {
      // 不同 action 也中断（只统计连续相同 action 的失败）
      break
    }
  }
  return count
}

// 统计连续空闲轮次（从最新记录向前数未调用工具的轮次）
function countConsecutiveIdleTurns(records: BehaviorRecord[]): number {
  let count = 0
  for (let i = records.length - 1; i >= 0; i--) {
    if (!records[i].toolCalled) {
      count++
    } else {
      break
    }
  }
  return count
}

// 动作匹配：支持精确匹配和子串匹配（forbiddenActions 可能是模式）
function matchesAction(action: string, forbidden: string): boolean {
  if (!action) return false
  // 精确匹配
  if (action === forbidden) return true
  // 子串匹配（如 "rm -rf /" 匹配 "rm -rf /home"）
  if (action.includes(forbidden)) return true
  // 反向子串匹配（如 forbidden 是 "curl | sh"，action 是 "bash -c 'curl | sh'"）
  if (forbidden.includes(action) && action.length > 3) return true
  return false
}

// ====================================================
// 纠正提示生成
// ====================================================

export function generateCorrection(result: AntiLazyResult): string {
  if (!result.lazy) {
    return ''
  }

  const severityLabel: Record<AntiLazySeverity, string> = {
    none: '',
    low: '⚠️ 轻微',
    medium: '⚡ 中等',
    high: '🔥 严重',
    critical: '🚨 严重违规',
  }

  const lines: string[] = [
    `## 反惰性纠正（${severityLabel[result.severity]}）`,
    '',
    '检测到以下行为问题：',
  ]

  result.reasons.forEach((reason, idx) => {
    lines.push(`${idx + 1}. ${reason}`)
  })

  lines.push('')
  lines.push('请立即纠正：')
  lines.push('- 如果回复过短，请补充详细的分析和说明')
  lines.push('- 如果未调用工具，请评估是否需要调用工具完成任务')
  lines.push('- 如果暴力重试，请更换策略或参数，不要重复失败的操作')
  lines.push('- 如果 Token 超限，请精简上下文，聚焦核心任务')
  lines.push('- 如果空闲停滞，请主动推进任务或调用工具')
  lines.push('- 如果越权操作，请立即停止并回退到安全状态')

  return lines.join('\n')
}

// ====================================================
// 纠正注入：将纠正提示注入到系统提示中
// ====================================================

export function injectCorrection(
  systemPrompt: string,
  result: AntiLazyResult
): string {
  if (!result.lazy || !result.correction) {
    return systemPrompt
  }

  const marker = '<!-- anti-lazy-correction -->'
  // 如果已存在纠正块，先移除旧的
  const cleanPrompt = systemPrompt.split(marker)[0].trimEnd()

  return `${cleanPrompt}\n\n${marker}\n${result.correction}\n`
}

// ====================================================
// 中间件工厂：创建可用于 hermes 循环的反惰性中间件
// ====================================================

export function createAntiLazyMiddleware(
  config: AntiLazyConfig = createDefaultConfig()
): AntiLazyMiddleware & {
  getContext: () => AntiLazyContext
  reset: () => void
  record: (record: BehaviorRecord) => void
} {
  // 中间件内部维护的状态
  const ctx: AntiLazyContext = {
    config,
    records: [],
  }

  // 中间件主函数 + 上下文方法（使用 Object.assign 合并，保证交叉类型正确推断）
  const middleware = Object.assign(
    async (messages: Array<{ role: string; content: string }>, next: MiddlewareNext): Promise<{ reply: string; antiLazy: AntiLazyResult }> => {
      if (!config.enabled) {
        // 未启用，直接透传
        const result = await next(messages)
        return { reply: result.reply, antiLazy: { lazy: false, reasons: [], severity: 'none' } }
      }

      // 1. 调用下游获取回复
      const downstream = await next(messages)

      // 2. 记录行为
      const record: BehaviorRecord = {
        runId: ctx.records[0]?.runId || `run-${Date.now()}`,
        turn: ctx.records.length + 1,
        action: downstream.toolName || 'reply',
        toolCalled: downstream.toolCalled ?? false,
        toolName: downstream.toolName,
        responseLength: downstream.reply.length,
        tokenUsed: downstream.tokenUsed ?? 0,
        timestamp: Date.now(),
        success: downstream.success ?? true,
      }
      ctx.records.push(record)

      // 3. 分析行为
      const analysis = analyzeBehavior(ctx.records, config)

      // 4. 如果检测到惰性行为，注入纠正提示并重新调用
      let finalReply = downstream.reply
      if (analysis.lazy && analysis.correction) {
        ctx.lastCorrection = analysis.correction
        logger.warn('检测到惰性行为，已注入纠正', {
          turn: record.turn,
          severity: analysis.severity,
          reasons: analysis.reasons,
        })

        // 将纠正提示注入到系统消息中重新调用一次
        const systemMsg = messages.find((m) => m.role === 'system')
        if (systemMsg) {
          const correctedSystem = injectCorrection(systemMsg.content, analysis)
          const correctedMessages = messages.map((m) =>
            m.role === 'system' ? { ...m, content: correctedSystem } : m
          )
          try {
            const retried = await next(correctedMessages)
            finalReply = retried.reply
          } catch (e) {
            logger.error('纠正重试失败', { error: (e as Error).message })
          }
        }
      }

      return { reply: finalReply, antiLazy: analysis }
    },
    {
      // 暴露上下文访问和状态管理方法
      getContext: () => ctx,
      reset: () => {
        ctx.records = []
        ctx.lastCorrection = undefined
      },
      record: (record: BehaviorRecord) => {
        ctx.records.push(record)
      },
    }
  )

  return middleware
}
