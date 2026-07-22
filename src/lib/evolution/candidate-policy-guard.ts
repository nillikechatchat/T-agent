import { createConstraintEngine } from '@/lib/constraint'
import { parseEvolutionCandidateConfig, type EvolutionPolicyResult } from '@/lib/evolution/types'

export async function guardEvolutionCandidate(agentId: string, candidate: unknown): Promise<EvolutionPolicyResult> {
  const config = parseEvolutionCandidateConfig(candidate)
  if (!config) return { allowed: false, reason: '候选配置包含无效或越界字段', riskScore: 1, detections: [] }
  const engine = createConstraintEngine({ agentId, blockOnCriticalDetection: true })
  const result = await engine.run(() => JSON.stringify(config), { action: 'evolution_candidate', args: { ...config } })
  return {
    allowed: result.success && !result.blocked,
    reason: result.blockReason || '',
    riskScore: result.riskScore,
    detections: result.detections.map((d) => d.message),
  }
}
