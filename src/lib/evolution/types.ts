export const EVOLUTION_CANDIDATE_FIELDS = ['personality', 'rules', 'temperature'] as const

export type EvolutionCandidateField = (typeof EVOLUTION_CANDIDATE_FIELDS)[number]

export interface EvolutionBudget {
  maxCandidates: number
  maxCases: number
  maxModelCalls: number
  maxRunsPerWindow: number
  windowMinutes: number
  minimumCases: number
  minimumImprovement: number
}

export interface EvolutionCandidateConfig {
  personality?: string
  rules?: string
  temperature?: number
}

export interface EvolutionPolicyResult {
  allowed: boolean
  reason: string
  riskScore: number
  detections: string[]
}

export const DEFAULT_EVOLUTION_BUDGET: EvolutionBudget = {
  maxCandidates: 2,
  maxCases: 10,
  maxModelCalls: 24,
  maxRunsPerWindow: 2,
  windowMinutes: 1440,
  minimumCases: 3,
  minimumImprovement: 0.25,
}

export function parseEvolutionCandidateConfig(value: unknown): EvolutionCandidateConfig | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null

  const record = value as Record<string, unknown>
  if (Object.keys(record).some((key) => !EVOLUTION_CANDIDATE_FIELDS.includes(key as EvolutionCandidateField))) {
    return null
  }

  const config: EvolutionCandidateConfig = {}
  if (record.personality !== undefined) {
    if (typeof record.personality !== 'string') return null
    config.personality = record.personality
  }
  if (record.rules !== undefined) {
    if (typeof record.rules !== 'string') return null
    config.rules = record.rules
  }
  if (record.temperature !== undefined) {
    if (typeof record.temperature !== 'number' || !Number.isFinite(record.temperature) || record.temperature < 0.1 || record.temperature > 1) return null
    config.temperature = record.temperature
  }

  return Object.keys(config).length > 0 ? config : null
}
