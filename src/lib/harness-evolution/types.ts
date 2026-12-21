// Harness 自进化类型定义

import type { MemoryEvidence } from '@/lib/memory-learning'

export const TRACE_CATEGORIES = ['general', 'code_review', 'api_design', 'debugging', 'research', 'writing'] as const
export type TraceCategory = (typeof TRACE_CATEGORIES)[number]

export const TRACE_FEEDBACKS = ['positive', 'negative', 'corrected'] as const
export type TraceFeedback = (typeof TRACE_FEEDBACKS)[number]

export const REDACTION_STATUSES = ['pending', 'redacted', 'clean'] as const
export type RedactionStatus = (typeof REDACTION_STATUSES)[number]

export const SKILL_STATUSES = ['draft', 'validated', 'active', 'archived'] as const
export type SkillStatus = (typeof SKILL_STATUSES)[number]

export const MEMORY_TIERS = ['hot', 'warm', 'cold'] as const
export type MemoryTier = (typeof MEMORY_TIERS)[number]

export const REBALANCE_ACTIONS = ['promote', 'demote', 'forget', 'merge'] as const
export type RebalanceAction = (typeof REBALANCE_ACTIONS)[number]

export interface ExecutionTraceData {
  agentId: string
  conversationId: string
  userInput: string
  reasoningSteps: string[]
  toolCalls: ToolCallRecord[]
  finalReply: string
  feedback?: TraceFeedback
  correctionText?: string
  category?: TraceCategory
  retrievalEvidence?: MemoryEvidence[]
}

export interface ToolCallRecord {
  name: string
  arguments: Record<string, unknown>
  result: string
  success: boolean
  durationMs: number
}

export interface SkillProposal {
  name: string
  description: string
  content: string
  category: TraceCategory
  changeSummary: string
  sourceTraceIds: string[]
}

export interface SkillValidationResult {
  skillId: string
  baselineScore: number
  candidateScore: number
  regressionDetected: boolean
  forgettingDetected: boolean
  evidence: string[]
}

export interface MetaSkillConfigData {
  skillGenerationStrategy: 'evo_skill' | 'manual' | 'hybrid'
  validationThreshold: number
  minTrajectoryCount: number
  forgettingDetectionEnabled: boolean
  memoryPromotionThreshold: number
  memoryDemotionDays: number
  memoryForgetDays: number
  promptEvolutionEnabled: boolean
  toolEvolutionEnabled: boolean
  controlEvolutionEnabled: boolean
}

export const DEFAULT_META_SKILL_CONFIG: MetaSkillConfigData = {
  skillGenerationStrategy: 'evo_skill',
  validationThreshold: 0.05,
  minTrajectoryCount: 3,
  forgettingDetectionEnabled: true,
  memoryPromotionThreshold: 5,
  memoryDemotionDays: 30,
  memoryForgetDays: 90,
  promptEvolutionEnabled: true,
  toolEvolutionEnabled: false,
  controlEvolutionEnabled: false,
}

export function parseMetaSkillConfig(value: unknown): MetaSkillConfigData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const record = value as Record<string, unknown>
  const config: MetaSkillConfigData = { ...DEFAULT_META_SKILL_CONFIG }
  if (record.skillGenerationStrategy !== undefined) {
    if (typeof record.skillGenerationStrategy !== 'string' || !['evo_skill', 'manual', 'hybrid'].includes(record.skillGenerationStrategy)) {
      return null
    }
    config.skillGenerationStrategy = record.skillGenerationStrategy as MetaSkillConfigData['skillGenerationStrategy']
  }
  if (record.validationThreshold !== undefined) {
    if (typeof record.validationThreshold !== 'number' || record.validationThreshold < 0 || record.validationThreshold > 1) return null
    config.validationThreshold = record.validationThreshold
  }
  if (record.minTrajectoryCount !== undefined) {
    if (typeof record.minTrajectoryCount !== 'number' || record.minTrajectoryCount < 1) return null
    config.minTrajectoryCount = Math.floor(record.minTrajectoryCount)
  }
  if (typeof record.forgettingDetectionEnabled === 'boolean') {
    config.forgettingDetectionEnabled = record.forgettingDetectionEnabled
  }
  if (record.memoryPromotionThreshold !== undefined) {
    if (typeof record.memoryPromotionThreshold !== 'number' || record.memoryPromotionThreshold < 1) return null
    config.memoryPromotionThreshold = Math.floor(record.memoryPromotionThreshold)
  }
  if (record.memoryDemotionDays !== undefined) {
    if (typeof record.memoryDemotionDays !== 'number' || record.memoryDemotionDays < 1) return null
    config.memoryDemotionDays = Math.floor(record.memoryDemotionDays)
  }
  if (record.memoryForgetDays !== undefined) {
    if (typeof record.memoryForgetDays !== 'number' || record.memoryForgetDays < 1) return null
    config.memoryForgetDays = Math.floor(record.memoryForgetDays)
  }
  if (typeof record.promptEvolutionEnabled === 'boolean') {
    config.promptEvolutionEnabled = record.promptEvolutionEnabled
  }
  if (typeof record.toolEvolutionEnabled === 'boolean') {
    config.toolEvolutionEnabled = record.toolEvolutionEnabled
  }
  if (typeof record.controlEvolutionEnabled === 'boolean') {
    config.controlEvolutionEnabled = record.controlEvolutionEnabled
  }
  return config
}

export const SENSITIVE_PATTERN = /(?:api[_-]?key|authorization|bearer|token|password)\s*[:=]\s*[^\s,;]+/gi

export function redactText(value: string): { value: string; redacted: boolean } {
  const redacted = value.replace(SENSITIVE_PATTERN, '[REDACTED]')
  return { value: redacted, redacted: redacted !== value }
}
