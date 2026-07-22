import { db } from '@/lib/db'
import { parseMetaSkillConfig, type MetaSkillConfigData, DEFAULT_META_SKILL_CONFIG } from '@/lib/harness-evolution/types'

export async function getMetaSkillConfig(agentId: string): Promise<MetaSkillConfigData> {
  const config = await db.metaSkillConfig.findUnique({ where: { agentId } })
  if (!config) return DEFAULT_META_SKILL_CONFIG
  return {
    skillGenerationStrategy: (['evo_skill', 'manual', 'hybrid'].includes(config.skillGenerationStrategy) ? config.skillGenerationStrategy : 'evo_skill') as MetaSkillConfigData['skillGenerationStrategy'],
    validationThreshold: config.validationThreshold,
    minTrajectoryCount: config.minTrajectoryCount,
    forgettingDetectionEnabled: config.forgettingDetectionEnabled,
    memoryPromotionThreshold: config.memoryPromotionThreshold,
    memoryDemotionDays: config.memoryDemotionDays,
    memoryForgetDays: config.memoryForgetDays,
    promptEvolutionEnabled: config.promptEvolutionEnabled,
    toolEvolutionEnabled: config.toolEvolutionEnabled,
    controlEvolutionEnabled: config.controlEvolutionEnabled,
  }
}

export async function updateMetaSkillConfig(agentId: string, updates: unknown): Promise<MetaSkillConfigData | null> {
  const config = parseMetaSkillConfig(updates)
  if (!config) return null
  await db.metaSkillConfig.upsert({
    where: { agentId },
    create: { agentId, ...config },
    update: config,
  })
  return config
}
