export interface ToolLoopObservation {
  tool: string
  args: Record<string, unknown>
  success: boolean
  output: string
  error?: string
}

const REPEATED_OBSERVATION_LIMIT = 3

// 基于对话复杂度的自适应轮次上限（E-Bench 论文启发：
// 长链条多步编排需要更多轮次，简单任务需要快速收敛）
export const TOOL_LOOP_ROUND_LIMITS: Record<string, number> = {
  simple: 5,
  moderate: 10,
  complex: 25,
  very_complex: 50,
} as const

export const DEFAULT_TOOL_LOOP_ROUNDS = TOOL_LOOP_ROUND_LIMITS.moderate

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  if (value && typeof value === 'object') {
    return `{${Object.entries(value as Record<string, unknown>)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`)
      .join(',')}}`
  }
  return JSON.stringify(value)
}

function observationSignature(observation: ToolLoopObservation): string {
  return stableStringify({
    tool: observation.tool,
    args: observation.args,
    success: observation.success,
    output: observation.output,
    error: observation.error ?? '',
  })
}

export class ToolLoopProgressTracker {
  private readonly signatures: string[] = []
  private readonly toolNames: string[][] = []
  private readonly maxRounds: number
  private roundCount = 0

  constructor(maxRounds: number = DEFAULT_TOOL_LOOP_ROUNDS) {
    this.maxRounds = maxRounds
  }

  record(observations: ToolLoopObservation[]): string | null {
    this.roundCount++
    if (observations.length === 0) return null

    const signature = observations.map(observationSignature).join('\n')
    this.signatures.push(signature)
    this.toolNames.push(observations.map((o) => o.tool).sort())

    // 1. 轮次预算耗尽
    if (this.roundCount > this.maxRounds) {
      return `工具循环已达到上限 ${this.maxRounds} 轮，请确认任务是否已完成或需要人工介入。`
    }

    // 2. 连续重复检测（原有逻辑）
    if (this.signatures.length >= REPEATED_OBSERVATION_LIMIT) {
      const recent = this.signatures.slice(-REPEATED_OBSERVATION_LIMIT)
      if (recent.every((item) => item === signature)) {
        return `连续 ${REPEATED_OBSERVATION_LIMIT} 次工具调用未产生新进展：工具、参数和结果完全相同。`
      }
    }

    // 3. 任务僵化检测：连续 5 轮使用相同工具组合但无新产出
    // （来源：E-Bench 论文发现模型会在不同工具间循环但毫无进展）
    if (this.toolNames.length >= 5) {
      const recentTools = this.toolNames.slice(-5)
      const allSameTools = recentTools.every(
        (tools) => tools.length === recentTools[0].length &&
          tools.every((t, i) => t === recentTools[0][i])
      )
      if (allSameTools) {
        const recentOutputs = observations.map((o) => o.output.length)
        const allDecreasing = recentOutputs.every((len, i) => {
          if (i === 0 || recentOutputs[i - 1] === 0) return true
          return len <= recentOutputs[i - 1]
        })
        if (allDecreasing) {
          return '连续 5 轮使用相同工具但产出递减：任务可能陷入无效循环，建议确认目标。'
        }
      }
    }

    return null
  }
}
