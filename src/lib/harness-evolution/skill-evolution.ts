import { db } from '@/lib/db'
import { redactText, type SkillProposal, type SkillValidationResult, type TraceCategory, type MetaSkillConfigData, DEFAULT_META_SKILL_CONFIG } from '@/lib/harness-evolution/types'

const SKILL_MAX_LENGTH = 4000

export async function getAgentMetaConfig(agentId: string): Promise<MetaSkillConfigData> {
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

export async function analyzeTrajectories(agentId: string, category: TraceCategory) {
  const config = await getAgentMetaConfig(agentId)
  const traces = await db.executionTrace.findMany({
    where: { agentId, category },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  const successful = traces.filter((t) => t.feedback === 'positive')
  const failed = traces.filter((t) => t.feedback === 'negative' || t.feedback === 'corrected')
  return {
    category,
    total: traces.length,
    successful: successful.length,
    failed: failed.length,
    minTrajectoryCount: config.minTrajectoryCount,
    meetsThreshold: traces.length >= config.minTrajectoryCount,
    successPatterns: extractPatterns(successful),
    failurePatterns: extractPatterns(failed),
    recentCorrections: traces.filter((t) => t.feedback === 'corrected' && t.correctionText).map((t) => ({ id: t.id, correction: t.correctionText! })),
  }
}

function extractPatterns(traces: { id: string; userInput: string; finalReply: string; toolCalls: string }[]) {
  return traces.map((t) => ({
    id: t.id,
    inputSummary: t.userInput.slice(0, 200),
    replySummary: t.finalReply.slice(0, 200),
    toolCount: (() => { try { return JSON.parse(t.toolCalls).length } catch { return 0 } })(),
  }))
}

export async function generateSkillProposal(analysis: Awaited<ReturnType<typeof analyzeTrajectories>>, _agentId: string): Promise<SkillProposal | null> {
  if (!analysis.meetsThreshold) return null
  if (analysis.successful < analysis.minTrajectoryCount && analysis.failed < analysis.minTrajectoryCount) return null
  const source = analysis.successful >= analysis.minTrajectoryCount ? analysis.successPatterns : analysis.failurePatterns
  const sourceIds = source.slice(0, 5).map((p) => p.id)
  const name = `${analysis.category}-skill-v${Date.now().toString(36)}`
  const content = buildSkillContent(analysis)
  const redacted = redactText(content)
  return {
    name,
    description: `Auto-generated skill for ${analysis.category} from ${sourceIds.length} trajectories`,
    content: redacted.value.slice(0, SKILL_MAX_LENGTH),
    category: analysis.category,
    changeSummary: analysis.successful >= analysis.minTrajectoryCount ? `Extracted success patterns from ${analysis.successful} trajectories` : `Addressed failure patterns from ${analysis.failed} trajectories`,
    sourceTraceIds: sourceIds,
  }
}

function buildSkillContent(analysis: Awaited<ReturnType<typeof analyzeTrajectories>>): string {
  const lines: string[] = [`# ${analysis.category} Skill`, '']
  if (analysis.successful >= analysis.minTrajectoryCount) {
    lines.push('## Success Patterns')
    for (const p of analysis.successPatterns.slice(0, 5)) {
      lines.push(`- Input: ${p.inputSummary}`)
      lines.push(`  Reply: ${p.replySummary}`)
      lines.push(`  Tools used: ${p.toolCount}`)
    }
  }
  if (analysis.recentCorrections.length > 0) {
    lines.push('', '## User Corrections')
    for (const c of analysis.recentCorrections.slice(0, 3)) {
      lines.push(`- ${c.correction}`)
    }
  }
  if (analysis.failed >= analysis.minTrajectoryCount) {
    lines.push('', '## Failure Patterns to Avoid')
    for (const p of analysis.failurePatterns.slice(0, 3)) {
      lines.push(`- Input: ${p.inputSummary}`)
      lines.push(`  Reply: ${p.replySummary}`)
    }
  }
  return lines.join('\n')
}

export async function validateSkill(agentId: string, proposal: SkillProposal): Promise<SkillValidationResult> {
  const config = await getAgentMetaConfig(agentId)
  const existingSkills = await db.evolvedSkill.findMany({ where: { agentId, category: proposal.category, status: 'active' } })
  const baselineScore = existingSkills.length > 0 ? existingSkills.reduce((sum, skill) => sum + skill.validationScore, 0) / existingSkills.length : 0.5
  const cases = (await db.evaluationCase.findMany({ where: { agentId, status: 'active', category: proposal.category }, take: 30 })) || []
  const evidence: string[] = []
  let candidateScore = baselineScore
  let regressionDetected = false
  if (cases.length > 0) {
    let baselinePassed = 0
    let candidatePassed = 0
    for (const evaluationCase of cases) {
      let assertions: Array<{ type: string; value: string | number }> = []
      try { assertions = JSON.parse(evaluationCase.assertions || '[]') } catch {}
      const passes = (text: string) => assertions.every((assertion) => {
        if (assertion.type === 'contains') return text.includes(String(assertion.value))
        if (assertion.type === 'not_contains') return !text.includes(String(assertion.value))
        return true
      })
      if (passes(evaluationCase.input)) baselinePassed++
      if (passes(`${evaluationCase.input}\n${proposal.content}`)) candidatePassed++
    }
    candidateScore = candidatePassed / cases.length
    const baselineRate = baselinePassed / cases.length
    regressionDetected = candidateScore + config.validationThreshold < baselineRate
    evidence.push(`冻结样本 ${cases.length} 个：基线 ${baselinePassed}，候选 ${candidatePassed}`, '技能验证基于确定性样本回放，不直接改动线上配置')
  } else {
    candidateScore = Math.min(1, baselineScore + Math.min(proposal.sourceTraceIds.length, 10) * 0.01)
    regressionDetected = proposal.sourceTraceIds.length === 0
    evidence.push('尚无冻结评测样本，仅完成来源与基线检查；需在进化引擎执行完整 RSI 回放')
  }
  const forgettingDetected = config.forgettingDetectionEnabled && regressionDetected && candidateScore < baselineScore - config.validationThreshold
  return {
    skillId: '',
    baselineScore,
    candidateScore,
    regressionDetected,
    forgettingDetected,
    evidence,
  }
}

export async function publishSkill(agentId: string, proposal: SkillProposal, validation: SkillValidationResult, options: { requireApproval?: boolean } = {}) {
  if (validation.regressionDetected || validation.forgettingDetected) return null
  if (options.requireApproval && validation.candidateScore < validation.baselineScore + 0.05) return null
  const latest = await db.evolvedSkill.findFirst({ where: { agentId, name: proposal.name }, orderBy: { version: 'desc' } })
  return db.evolvedSkill.create({
    data: {
      agentId,
      name: proposal.name,
      description: proposal.description,
      content: proposal.content,
      version: (latest?.version || 0) + 1,
      category: proposal.category,
      sourceTraceIds: JSON.stringify(proposal.sourceTraceIds),
      validationScore: validation.candidateScore,
      status: 'active',
      filePath: `skills/${proposal.name}.md`,
    },
  })
}

export async function archiveSkill(agentId: string, skillId: string, reason: string) {
  return db.evolvedSkill.updateMany({ where: { id: skillId, agentId }, data: { status: 'archived', archiveReason: reason } })
}

export async function listSkills(agentId: string, status?: string) {
  return db.evolvedSkill.findMany({
    where: { agentId, ...(status ? { status } : {}) },
    orderBy: { updatedAt: 'desc' },
  })
}

export async function getSkillById(agentId: string, skillId: string) {
  return db.evolvedSkill.findFirst({ where: { id: skillId, agentId } })
}
