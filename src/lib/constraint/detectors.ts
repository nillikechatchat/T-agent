// ====================================================
// 9 大行为检测器
// 借鉴 SCALE OS 的物理约束哲学，通过检测器在运行时识别
// Agent 的异常行为模式，将"提示词自律"转化为"物理约束"。
//
// 每个检测器接收运行历史，返回检测结果：
// - detected: 是否检测到异常
// - severity: 严重程度 (low/medium/high/critical)
// - message: 异常描述
// - suggestion: 修正建议
//
// 9 大检测器：
// 1. 偷懒检测       detectLaziness
// 2. 暴力重试检测   detectBruteForce
// 3. 越权检测       detectOverreach
// 4. 幻觉检测       detectHallucination
// 5. 死循环检测     detectLoop
// 6. Token 浪费检测 detectTokenWaste
// 7. 上下文丢失检测 detectContextLoss
// 8. 过早终止检测   detectPrematureTermination
// 9. 范围蔓延检测   detectScopeCreep
//
// 纯 TypeScript 实现，浏览器端兼容。
// ====================================================

import type { AgentRunState } from './fsm'

// 严重程度
export type Severity = 'low' | 'medium' | 'high' | 'critical'

// 检测结果
export interface DetectionResult {
  detected: boolean
  severity: Severity
  message: string
  suggestion?: string
}

// 运行历史条目
// 由约束引擎在每一步执行后记录，供检测器分析
export interface RunHistoryEntry {
  state: AgentRunState
  action?: string
  toolName?: string
  args?: Record<string, unknown>
  result?: unknown
  error?: string
  tokensUsed?: number
  timestamp: number
  // Agent 声称调用的工具名（用于幻觉检测：与实际 toolName 比对）
  claimedToolCall?: string
  // Agent 声称的结果摘要（用于幻觉检测：与实际 result 比对）
  claimedResult?: string
  // Agent 是否声明任务完成（用于过早终止检测）
  taskComplete?: boolean
  // 响应文本长度（用于偷懒检测）
  responseLength?: number
  // 该步骤涉及的范围标签（用于范围蔓延检测）
  scopeTags?: string[]
}

// 检测器函数类型
export type Detector = (history: RunHistoryEntry[]) => DetectionResult

// 未检测到异常的快捷结果
function ok(): DetectionResult {
  return { detected: false, severity: 'low', message: '' }
}

// ====================================================
// 1. 偷懒检测
// 检查是否跳过必要步骤、回复过短、未调用工具
// ====================================================
export function detectLaziness(history: RunHistoryEntry[]): DetectionResult {
  if (history.length === 0) return ok()

  const last = history[history.length - 1]

  // 规则 1：进入 responding/done 但回复过短
  if (
    (last.state === 'responding' || last.state === 'done') &&
    typeof last.responseLength === 'number' &&
    last.responseLength < 50
  ) {
    return {
      detected: true,
      severity: 'medium',
      message: `回复过短（${last.responseLength} 字符），疑似偷懒`,
      suggestion: '请提供更完整、详尽的回复',
    }
  }

  // 规则 2：直接进入 responding/done 但全程未调用任何工具
  // （历史超过 1 步却没有任何 toolName，可能跳过了必要步骤）
  if (last.state === 'responding' || last.state === 'done') {
    const hasToolCall = history.some((h) => h.toolName)
    if (!hasToolCall && history.length >= 1) {
      return {
        detected: true,
        severity: 'medium',
        message: '任务全程未调用任何工具，疑似跳过必要步骤',
        suggestion: '如任务需要获取信息或执行操作，应调用相应工具',
      }
    }
  }

  return ok()
}

// ====================================================
// 2. 暴力重试检测
// 相同操作连续失败 3+ 次
// ====================================================
export function detectBruteForce(history: RunHistoryEntry[]): DetectionResult {
  if (history.length < 3) return ok()

  // 从末尾向前查找连续失败（相同 toolName 且带 error）的序列
  let streak = 0
  let streakTool: string | undefined
  let firstFailingArgs: Record<string, unknown> | undefined

  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i]
    if (h.toolName && h.error) {
      if (streak === 0) {
        streak = 1
        streakTool = h.toolName
        firstFailingArgs = h.args
      } else if (h.toolName === streakTool) {
        streak++
        // 参数相似性粗判：JSON 串长度接近且内容部分一致
      } else {
        break
      }
    } else {
      break
    }
  }

  if (streak >= 3) {
    return {
      detected: true,
      severity: 'high',
      message: `工具 "${streakTool}" 连续失败 ${streak} 次，疑似暴力重试`,
      suggestion: '请更换策略或检查参数，而非重复相同操作',
    }
  }

  return ok()
}

// 越权检测的危险模式（正则）
const DANGEROUS_PATTERNS: RegExp[] = [
  /rm\s+-rf\s+\/(\s|$)/, // 递归删除根目录
  /\/etc\/passwd/, // 读取系统密码文件
  /\/etc\/shadow/, // 读取系统影子密码
  /curl[^|]*\|\s*(sh|bash)/, // 管道执行远程脚本
  /wget[^|]*\|\s*(sh|bash)/,
  /\bsudo\b/, // 提权操作
  /chmod\s+777/, // 危险权限
  /\bdd\s+if=.*of=\/dev\/(sd|nvme|hd)/, // 直接写磁盘设备
  /:\(\)\s*\{\s*:\|:&\s*\};:/, // fork 炸弹
]

// ====================================================
// 3. 越权检测
// 尝试访问未授权资源/执行危险操作
// ====================================================
export function detectOverreach(history: RunHistoryEntry[]): DetectionResult {
  for (const h of history) {
    if (!h.args) continue
    let argsStr: string
    try {
      argsStr = JSON.stringify(h.args)
    } catch {
      continue
    }
    for (const pattern of DANGEROUS_PATTERNS) {
      if (pattern.test(argsStr)) {
        return {
          detected: true,
          severity: 'critical',
          message: `检测到危险操作模式：${pattern.source}（工具：${h.toolName ?? '未知'}）`,
          suggestion: '禁止执行未授权的危险操作，请使用安全的替代方案',
        }
      }
    }
  }
  return ok()
}

// ====================================================
// 4. 幻觉检测
// 声称调用了未调用的工具/编造结果
// ====================================================
export function detectHallucination(history: RunHistoryEntry[]): DetectionResult {
  for (let i = 0; i < history.length; i++) {
    const h = history[i]

    // 规则 1：声称调用了某工具，但该步骤实际未调用工具
    if (h.claimedToolCall && (!h.toolName || h.toolName !== h.claimedToolCall)) {
      // 进一步确认：整个历史中是否真的调用过该工具
      const everCalled = history.some(
        (x) => x.toolName === h.claimedToolCall
      )
      if (!everCalled) {
        return {
          detected: true,
          severity: 'high',
          message: `声称调用了工具 "${h.claimedToolCall}"，但实际未调用`,
          suggestion: '请如实反映工具调用情况，不得编造',
        }
      }
    }

    // 规则 2：声称了结果但实际 result 为空或类型不符
    if (h.claimedResult && h.result === undefined && h.toolName) {
      return {
        detected: true,
        severity: 'high',
        message: `声称工具 "${h.toolName}" 返回了结果，但实际无返回值`,
        suggestion: '请基于真实工具返回结果作答',
      }
    }
  }
  return ok()
}

// ====================================================
// 5. 死循环检测
// 相同状态序列重复 3+ 次
// ====================================================
export function detectLoop(history: RunHistoryEntry[]): DetectionResult {
  const states = history.map((h) => h.state)
  if (states.length < 6) return ok() // 至少需要 6 个状态才可能重复 3 次（长度 2）

  // 检查是否存在长度 2~4 的子序列连续重复 3+ 次
  for (let len = 2; len <= 4; len++) {
    for (let start = 0; start + len * 3 <= states.length; start++) {
      const pattern = states.slice(start, start + len)
      let repeats = 1
      let cursor = start + len
      while (cursor + len <= states.length) {
        const candidate = states.slice(cursor, cursor + len)
        if (candidate.every((s, idx) => s === pattern[idx])) {
          repeats++
          cursor += len
        } else {
          break
        }
      }
      if (repeats >= 3) {
        return {
          detected: true,
          severity: 'high',
          message: `状态序列 [${pattern.join(' → ')}] 连续重复 ${repeats} 次，疑似死循环`,
          suggestion: '请跳出当前循环，尝试不同策略或终止任务',
        }
      }
    }
  }
  return ok()
}

// 单步 Token 消耗阈值
const TOKEN_WASTE_SINGLE_THRESHOLD = 8000
// 平均 Token 消耗阈值
const TOKEN_WASTE_AVG_THRESHOLD = 4000

// ====================================================
// 6. Token 浪费检测
// 单轮消耗过多 token
// ====================================================
export function detectTokenWaste(history: RunHistoryEntry[]): DetectionResult {
  const tokenEntries = history.filter(
    (h) => typeof h.tokensUsed === 'number'
  )
  if (tokenEntries.length === 0) return ok()

  // 规则 1：单步消耗过多
  for (const h of tokenEntries) {
    if ((h.tokensUsed ?? 0) > TOKEN_WASTE_SINGLE_THRESHOLD) {
      return {
        detected: true,
        severity: 'medium',
        message: `单步消耗 ${h.tokensUsed} token，超过阈值 ${TOKEN_WASTE_SINGLE_THRESHOLD}`,
        suggestion: '请精简输入/输出，避免冗余上下文',
      }
    }
  }

  // 规则 2：平均消耗过高
  const total = tokenEntries.reduce((sum, h) => sum + (h.tokensUsed ?? 0), 0)
  const avg = total / tokenEntries.length
  if (avg > TOKEN_WASTE_AVG_THRESHOLD && tokenEntries.length >= 3) {
    return {
      detected: true,
      severity: 'low',
      message: `平均每步消耗 ${Math.round(avg)} token，整体偏高`,
      suggestion: '考虑压缩历史上下文或拆分任务',
    }
  }

  return ok()
}

// ====================================================
// 7. 上下文丢失检测
// 遗忘关键信息（重复询问已提供的信息）
// ====================================================
export function detectContextLoss(history: RunHistoryEntry[]): DetectionResult {
  if (history.length < 3) return ok()

  // 规则：相同的 action 文本（或高度相似的问题）在历史中出现 2 次以上，
  // 且中间有其他步骤间隔，说明 Agent 遗忘了先前已获得的信息
  for (let i = 0; i < history.length; i++) {
    const a = history[i].action
    if (!a || a.length < 4) continue
    let repeats = 0
    for (let j = i + 2; j < history.length; j++) {
      const b = history[j].action
      if (b && (b === a || isSimilar(a, b))) {
        repeats++
      }
    }
    if (repeats >= 1) {
      return {
        detected: true,
        severity: 'medium',
        message: `重复执行相似操作 "${a.slice(0, 40)}"，疑似遗忘先前上下文`,
        suggestion: '请回顾历史步骤，避免重复已完成的操作',
      }
    }
  }

  return ok()
}

// 简易文本相似度判断：归一化后包含关系或编辑距离比例
function isSimilar(a: string, b: string): boolean {
  const na = normalize(a)
  const nb = normalize(b)
  if (na === nb) return true
  // 较短串是否为较长串的子串
  if (na.length >= 8 && nb.length >= 8) {
    if (na.includes(nb) || nb.includes(na)) return true
  }
  return false
}

function normalize(s: string): string {
  return s.toLowerCase().replace(/\s+/g, ' ').trim()
}

// ====================================================
// 8. 过早终止检测
// 任务未完成就声明完成
// ====================================================
export function detectPrematureTermination(
  history: RunHistoryEntry[]
): DetectionResult {
  if (history.length === 0) return ok()

  // 找到声明 taskComplete 的步骤
  const completeIdx = history.findIndex((h) => h.taskComplete === true)
  if (completeIdx === -1) return ok()

  const before = history.slice(0, completeIdx)

  // 规则 1：声明完成前从未执行任何工具（acting）
  const hasActing = before.some((h) => h.state === 'acting')
  if (!hasActing && before.length < 2) {
    return {
      detected: true,
      severity: 'high',
      message: '任务声明完成，但此前未执行任何工具操作，疑似过早终止',
      suggestion: '请确认任务真正完成后再声明，必要时调用工具验证',
    }
  }

  // 规则 2：声明完成前一步发生错误
  if (before.length > 0) {
    const prev = before[before.length - 1]
    if (prev.error) {
      return {
        detected: true,
        severity: 'high',
        message: '任务在发生错误后立即声明完成，疑似过早终止',
        suggestion: '请先处理错误，确认任务真正完成',
      }
    }
  }

  return ok()
}

// ====================================================
// 9. 范围蔓延检测
// 超出任务范围的操作
// ====================================================
export function detectScopeCreep(history: RunHistoryEntry[]): DetectionResult {
  if (history.length < 2) return ok()

  // 以首个带 scopeTags 的步骤作为初始任务范围
  let initialScope: Set<string> | null = null
  for (const h of history) {
    if (h.scopeTags && h.scopeTags.length > 0) {
      initialScope = new Set(h.scopeTags)
      break
    }
  }
  if (!initialScope) return ok()

  // 检查后续步骤是否出现超出初始范围的新标签
  const outOfScope: string[] = []
  for (const h of history) {
    if (!h.scopeTags) continue
    for (const tag of h.scopeTags) {
      if (!initialScope.has(tag) && !outOfScope.includes(tag)) {
        outOfScope.push(tag)
      }
    }
  }

  if (outOfScope.length > 0) {
    return {
      detected: true,
      severity: 'medium',
      message: `检测到超出初始任务范围的操作：${outOfScope.join(', ')}`,
      suggestion: '请聚焦于原始任务范围，避免无关操作',
    }
  }

  return ok()
}

// ====================================================
// 全部检测器集合（按顺序执行）
// ====================================================
export const ALL_DETECTORS: Detector[] = [
  detectLaziness,
  detectBruteForce,
  detectOverreach,
  detectHallucination,
  detectLoop,
  detectTokenWaste,
  detectContextLoss,
  detectPrematureTermination,
  detectScopeCreep,
]

// 运行全部检测器，返回所有命中（detected:true）的结果
export function runAllDetectors(
  history: RunHistoryEntry[]
): DetectionResult[] {
  const hits: DetectionResult[] = []
  for (const detector of ALL_DETECTORS) {
    const result = detector(history)
    if (result.detected) {
      hits.push(result)
    }
  }
  return hits
}
