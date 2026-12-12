import {
  evaluateLoopProgressWithMoonBit,
  type MoonBitLoopRoundSummary,
} from '@/lib/constraint/moonbit-runtime'

export interface ToolLoopObservation {
  tool: string
  args: Record<string, unknown>
  success: boolean
  output: string
  error?: string
}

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
  private readonly rounds: MoonBitLoopRoundSummary[] = []
  private readonly maxRounds: number
  private roundCount = 0

  constructor(maxRounds: number = DEFAULT_TOOL_LOOP_ROUNDS) {
    this.maxRounds = maxRounds
  }

  record(observations: ToolLoopObservation[]): string | null {
    this.roundCount++
    if (observations.length === 0) return null

    const signature = observations.map(observationSignature).join('\n')
    this.rounds.push({
      signature,
      tools: observations.map((o) => o.tool).sort(),
      outputLengths: observations.map((o) => o.output.length),
    })

    return evaluateLoopProgressWithMoonBit(this.rounds, this.maxRounds, this.roundCount)
  }
}
