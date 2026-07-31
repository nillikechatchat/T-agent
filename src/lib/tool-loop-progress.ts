export interface ToolLoopObservation {
  tool: string
  args: Record<string, unknown>
  success: boolean
  output: string
  error?: string
}

const REPEATED_OBSERVATION_LIMIT = 3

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

  record(observations: ToolLoopObservation[]): string | null {
    if (observations.length === 0) return null

    const signature = observations.map(observationSignature).join('\n')
    this.signatures.push(signature)
    if (this.signatures.length < REPEATED_OBSERVATION_LIMIT) return null

    const recent = this.signatures.slice(-REPEATED_OBSERVATION_LIMIT)
    if (recent.every((item) => item === signature)) {
      return `连续 ${REPEATED_OBSERVATION_LIMIT} 次工具调用未产生新进展：工具、参数和结果完全相同。`
    }
    return null
  }
}
