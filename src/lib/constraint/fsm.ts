// ====================================================

import { isLegalTransition as moonBitIsLegalTransition } from './moonbit-runtime'
// FSM 状态机模块
// 借鉴 SCALE OS 的"物理约束替代提示词自律"哲学，
// 通过有限状态机约束 Agent 运行时的合法状态转换，
// 防止 Agent 进入非法状态或陷入无限循环。
//
// 设计目标：
// 1. 显式定义合法状态转换映射，非法转换直接抛错
// 2. 限制最大转换次数，防止无限循环
// 3. 记录完整状态历史，供检测器分析
// 4. 合法转换由 MoonBit JS runtime 提供，状态历史由 TypeScript 管理
// ====================================================

// Agent 运行时状态
export type AgentRunState =
  | 'idle' // 空闲，等待任务
  | 'thinking' // 思考中，规划下一步
  | 'acting' // 执行中，调用工具
  | 'observing' // 观察中，处理工具结果
  | 'responding' // 响应中，生成最终回复
  | 'error' // 错误状态
  | 'done' // 完成

const AGENT_RUN_STATES: AgentRunState[] = [
  'idle',
  'thinking',
  'acting',
  'observing',
  'responding',
  'error',
  'done',
]

export const LEGAL_TRANSITIONS = Object.fromEntries(
  AGENT_RUN_STATES.map((from) => [
    from,
    AGENT_RUN_STATES.filter((to) => moonBitIsLegalTransition(from, to)),
  ])
) as Record<AgentRunState, AgentRunState[]>

export function isLegalTransition(
  from: AgentRunState,
  to: AgentRunState
): boolean {
  return moonBitIsLegalTransition(from, to)
}

// 状态历史记录条目
export interface StateHistoryEntry {
  from: AgentRunState
  to: AgentRunState
  timestamp: number
  reason?: string
}

// 非法状态转换错误
export class IllegalTransitionError extends Error {
  readonly from: AgentRunState
  readonly to: AgentRunState
  constructor(from: AgentRunState, to: AgentRunState) {
    super(`非法状态转换：${from} → ${to}`)
    this.name = 'IllegalTransitionError'
    this.from = from
    this.to = to
  }
}

// 超出最大转换次数错误
export class MaxTransitionsExceededError extends Error {
  readonly maxTransitions: number
  constructor(maxTransitions: number) {
    super(`超出最大状态转换次数限制：${maxTransitions}`)
    this.name = 'MaxTransitionsExceededError'
    this.maxTransitions = maxTransitions
  }
}

// 状态机配置
export interface StateMachineOptions {
  initialState?: AgentRunState
  maxTransitions?: number
}

// 有限状态机
// 管理状态转换，校验合法性，记录历史，限制转换次数
export class StateMachine {
  private currentState: AgentRunState
  private readonly history: StateHistoryEntry[] = []
  private readonly maxTransitions: number

  constructor(options: StateMachineOptions = {}) {
    this.currentState = options.initialState ?? 'idle'
    this.maxTransitions = options.maxTransitions ?? 8
  }

  // 获取当前状态
  getCurrentState(): AgentRunState {
    return this.currentState
  }

  // 判断是否可转换到目标状态
  canTransitionTo(to: AgentRunState): boolean {
    return isLegalTransition(this.currentState, to)
  }

  // 执行状态转换
  // 校验合法性，非法转换抛出 IllegalTransitionError
  // 超出最大转换次数抛出 MaxTransitionsExceededError
  transition(to: AgentRunState, reason?: string): void {
    if (!this.canTransitionTo(to)) {
      throw new IllegalTransitionError(this.currentState, to)
    }
    if (this.history.length >= this.maxTransitions) {
      throw new MaxTransitionsExceededError(this.maxTransitions)
    }
    const from = this.currentState
    this.history.push({ from, to, timestamp: Date.now(), reason })
    this.currentState = to
  }

  // 获取状态历史（只读副本）
  getHistory(): StateHistoryEntry[] {
    return [...this.history]
  }

  // 获取已转换次数
  getTransitionCount(): number {
    return this.history.length
  }

  // 重置状态机到指定状态并清空历史
  reset(state: AgentRunState = 'idle'): void {
    this.currentState = state
    this.history.length = 0
  }

  // 是否已达最大转换次数
  isExhausted(): boolean {
    return this.history.length >= this.maxTransitions
  }

  // 获取最大转换次数配置
  getMaxTransitions(): number {
    return this.maxTransitions
  }
}
