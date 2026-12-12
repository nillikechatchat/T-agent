// ====================================================
// 物理约束层 - 统一导出与约束引擎
// 借鉴 SCALE OS 的"物理约束替代提示词自律"哲学，
// 将 FSM 状态机、Hook 拦截器、行为检测器三者集成，
// 形成 Agent 运行时的物理约束引擎。
//
// 核心理念：
// - 不依赖 LLM 的"自觉"来遵守规则，而是通过状态机、
//   Hook、检测器在物理层面强制约束 Agent 行为。
// - 提示词是"建议"，物理约束是"法律"。
//
// 模块组成：
// - fsm.ts       : 有限状态机，约束合法状态转换
// - hooks.ts     : Hook 拦截器，在关键节点注入约束逻辑
// - detectors.ts : 9 大行为检测器，识别异常行为模式
// - index.ts     : 统一导出 + ConstraintEngine 约束引擎
//
// MoonBit 实现纯约束逻辑，TypeScript 保留异步 Hook/action 编排。
// ====================================================

// FSM 状态机
export {
  type AgentRunState,
  type StateHistoryEntry,
  type StateMachineOptions,
  LEGAL_TRANSITIONS,
  IllegalTransitionError,
  MaxTransitionsExceededError,
  StateMachine,
} from './fsm'

// Hook 拦截器
export {
  type HookType,
  type HookContext,
  type HookResult,
  type HookHandler,
  HookRegistry,
} from './hooks'

// 行为检测器
export {
  type Severity,
  type DetectionResult,
  type RunHistoryEntry,
  type Detector,
  detectLaziness,
  detectBruteForce,
  detectOverreach,
  detectHallucination,
  detectLoop,
  detectTokenWaste,
  detectContextLoss,
  detectPrematureTermination,
  detectScopeCreep,
  ALL_DETECTORS,
  runAllDetectors,
} from './detectors'

import { StateMachine, type AgentRunState } from './fsm'
import { HookRegistry, type HookContext } from './hooks'
import { moonBitRiskScore } from './moonbit-runtime'
import {
  type Detector,
  type DetectionResult,
  type RunHistoryEntry,
  ALL_DETECTORS,
  runAllDetectors,
} from './detectors'

// Action 执行函数：接收完整上下文，返回执行结果
export type ActionFn = (ctx: HookContext) => Promise<unknown> | unknown

// 约束引擎单次运行结果
export interface ConstraintRunResult {
  // 是否成功执行（未被 Hook 拦截且未抛错）
  success: boolean
  // action 的返回值
  result?: unknown
  // 错误信息（执行抛错时）
  error?: string
  // 本步骤命中的检测器结果
  detections: DetectionResult[]
  // 风险评分 0-1（基于检测器严重度加权计算）
  // 0 = 无风险，<0.3 = 低风险，<0.6 = 中风险，>=0.6 = 高风险
  riskScore: number
  // 是否被 Hook 拦截（pre-action 返回 allow:false）
  blocked: boolean
  // 拦截或失败原因
  blockReason?: string
  // 是否命中 critical 级别检测
  hasCriticalDetection: boolean
  // 执行后的运行状态
  state: AgentRunState
  // 当前完整历史（只读副本）
  history: RunHistoryEntry[]
}

/**
 * 计算综合风险评分 0-1
 * 公式: max(各检测器分数) + 0.05 × (非低风险检测数 - 1)，上限 1.0
 */
export function computeRiskScore(detections: DetectionResult[]): number {
  return moonBitRiskScore(detections)
}

// 约束引擎配置
export interface ConstraintEngineOptions {
  agentId?: string
  runId?: string
  // FSM 最大转换次数，默认 36（由调用方根据工具轮次动态计算覆盖）
  maxTransitions?: number
  // 自定义检测器集合，默认使用全部 9 大检测器
  detectors?: Detector[]
  // 命中 critical 检测时是否标记运行失败，默认 true
  blockOnCriticalDetection?: boolean
  // 初始状态，默认 'idle'
  initialState?: AgentRunState
}

// 约束引擎
// 集成 FSM、Hook、检测器，提供 run(action, ctx) 方法
// run 流程：pre-action hook → 状态转换 → 执行 action → 检测器检查 → post-action hook
export class ConstraintEngine {
  readonly fsm: StateMachine
  readonly hooks: HookRegistry
  readonly detectors: Detector[]
  private readonly history: RunHistoryEntry[] = []
  private readonly agentId: string
  private readonly runId: string
  private readonly blockOnCritical: boolean
  private readonly usesBuiltInDetectors: boolean

  constructor(options: ConstraintEngineOptions = {}) {
    this.agentId = options.agentId ?? 'default-agent'
    this.runId = options.runId ?? `run-${Date.now().toString(36)}`
    this.blockOnCritical = options.blockOnCriticalDetection ?? true
    this.usesBuiltInDetectors = options.detectors === undefined
    this.detectors = options.detectors ?? [...ALL_DETECTORS]
    this.fsm = new StateMachine({
      initialState: options.initialState ?? 'idle',
      maxTransitions: options.maxTransitions ?? 36,
    })
    this.hooks = new HookRegistry()
  }

  // 执行一个 action 步骤
  // ctx 为部分上下文，引擎会补全 agentId/runId/state/timestamp
  async run(
    action: ActionFn,
    ctx: Partial<HookContext> = {}
  ): Promise<ConstraintRunResult> {
    const fullCtx: HookContext = {
      agentId: this.agentId,
      runId: this.runId,
      state: this.fsm.getCurrentState(),
      timestamp: Date.now(),
      ...ctx,
    }

    // ---------- 1. pre-action hook ----------
    const preResult = await this.hooks.execute('pre-action', fullCtx)
    if (!preResult.allow) {
      // 被 Hook 拦截，action 不执行
      return this.buildResult({
        success: false,
        blocked: true,
        blockReason: preResult.reason ?? '被 pre-action Hook 拦截',
        error: preResult.reason,
      })
    }
    // 合并 Hook 对上下文的修改
    const effectiveCtx: HookContext = { ...fullCtx, ...(preResult.modify ?? {}) }

    // ---------- 2. 状态转换 → acting ----------
    try {
      this.transitionToActing()
    } catch (e) {
      return this.buildResult({
        success: false,
        blocked: true,
        blockReason: (e as Error).message,
        error: (e as Error).message,
      })
    }

    // 触发 on-state-change hook（异步触发，不阻塞主流程）
    void this.hooks.execute('on-state-change', {
      ...effectiveCtx,
      state: this.fsm.getCurrentState(),
    })

    // ---------- 3. 执行 action ----------
    let result: unknown
    let actionError: string | undefined
    try {
      result = await action(effectiveCtx)
    } catch (e) {
      actionError = (e as Error).message
      // 转入 error 状态
      if (this.fsm.canTransitionTo('error')) {
        this.fsm.transition('error', actionError)
      }
      // 触发 on-error hook
      await this.hooks.execute('on-error', {
        ...effectiveCtx,
        state: this.fsm.getCurrentState(),
        error: actionError,
      })
      // 记录历史
      this.recordEntry(effectiveCtx, undefined, actionError)
      return this.buildResult({
        success: false,
        error: actionError,
      })
    }

    // ---------- 4. 状态转换 → observing ----------
    try {
      if (this.fsm.canTransitionTo('observing')) {
        this.fsm.transition('observing')
      }
    } catch {
      // 转换失败不阻断结果返回
    }

    // ---------- 5. 记录历史 + 检测器检查 ----------
    this.recordEntry(effectiveCtx, result, undefined)
    const detections = this.runDetectors()
    const hasCritical = detections.some((d) => d.severity === 'critical')

    // ---------- 6. post-action hook ----------
    await this.hooks.execute('post-action', {
      ...effectiveCtx,
      state: this.fsm.getCurrentState(),
      result,
    })

    // ---------- 7. 返回结果 ----------
    const success = !(this.blockOnCritical && hasCritical)
    return this.buildResult({
      success,
      result,
      detections,
      hasCriticalDetection: hasCritical,
      blocked: this.blockOnCritical && hasCritical,
      blockReason:
        this.blockOnCritical && hasCritical
          ? '命中 critical 级别行为检测'
          : undefined,
    })
  }

  // 主动进入 thinking 状态（在两次 run 之间调用）
  think(reason?: string): void {
    if (this.fsm.canTransitionTo('thinking')) {
      this.fsm.transition('thinking', reason)
    }
  }

  // 进入 responding 状态（生成最终回复前调用）
  respond(reason?: string): void {
    if (this.fsm.canTransitionTo('responding')) {
      this.fsm.transition('responding', reason)
    }
  }

  // 标记任务完成
  finish(reason?: string): void {
    if (this.fsm.canTransitionTo('done')) {
      this.fsm.transition('done', reason)
    }
  }

  // 获取当前运行状态
  getState(): AgentRunState {
    return this.fsm.getCurrentState()
  }

  // 获取运行历史（只读副本）
  getHistory(): RunHistoryEntry[] {
    return [...this.history]
  }

  // 重置引擎（状态机 + 历史）
  reset(state: AgentRunState = 'idle'): void {
    this.fsm.reset(state)
    this.history.length = 0
  }

  // ---------- 内部方法 ----------

  // 将状态机推进到 acting 状态
  // 根据当前状态自动选择合法路径：
  //   idle → thinking → acting
  //   thinking → acting
  //   observing → thinking → acting
  //   acting → (已在目标状态，直接返回)
  private transitionToActing(): void {
    const current = this.fsm.getCurrentState()
    if (current === 'acting') return

    if (current === 'idle' || current === 'observing') {
      // 先进入 thinking
      if (!this.fsm.canTransitionTo('thinking')) {
        throw new Error(`无法从 ${current} 转换到 thinking 状态`)
      }
      this.fsm.transition('thinking', '准备执行 action')
    }

    const state = this.fsm.getCurrentState()
    if (state !== 'acting') {
      if (!this.fsm.canTransitionTo('acting')) {
        throw new Error(`无法从 ${state} 转换到 acting 状态`)
      }
      this.fsm.transition('acting', '开始执行 action')
    }
  }

  // 记录一条历史
  private recordEntry(
    ctx: HookContext,
    result: unknown,
    error: string | undefined
  ): void {
    const entry: RunHistoryEntry = {
      state: this.fsm.getCurrentState(),
      action: ctx.action,
      toolName: ctx.toolName,
      args: ctx.args,
      result,
      error,
      timestamp: ctx.timestamp,
      tokensUsed: ctx.tokensUsed,
      claimedToolCall: ctx.claimedToolCall,
      claimedResult: ctx.claimedResult,
      taskComplete: ctx.taskComplete,
      responseLength: ctx.responseLength,
      scopeTags: ctx.scopeTags ? [...ctx.scopeTags] : undefined,
    }
    this.history.push(entry)
  }

  // 运行全部检测器，返回命中结果
  private runDetectors(): DetectionResult[] {
    if (this.usesBuiltInDetectors) {
      try {
        return runAllDetectors(this.history)
      } catch {
        return []
      }
    }
    const hits: DetectionResult[] = []
    for (const detector of this.detectors) {
      try {
        const r = detector(this.history)
        if (r.detected) hits.push(r)
      } catch {
        // 单个检测器异常不影响其他检测器
      }
    }
    return hits
  }

  // 构建运行结果
  private buildResult(partial: Partial<ConstraintRunResult>): ConstraintRunResult {
    const detections = partial.detections ?? []
    return {
      success: partial.success ?? false,
      result: partial.result,
      error: partial.error,
      detections,
      riskScore: computeRiskScore(detections),
      blocked: partial.blocked ?? false,
      blockReason: partial.blockReason,
      hasCriticalDetection: partial.hasCriticalDetection ?? false,
      state: this.fsm.getCurrentState(),
      history: this.getHistory(),
    }
  }
}

// 约束引擎工厂函数
// 创建 FSM + Hook 注册表 + 检测器集成的约束引擎
export function createConstraintEngine(
  options?: ConstraintEngineOptions
): ConstraintEngine {
  return new ConstraintEngine(options ?? {})
}
