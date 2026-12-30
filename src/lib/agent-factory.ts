import { chatCompletion, resolveModel } from '@/lib/llm'
import { createNamedLogger } from '@/lib/logger'
import type { AgentType } from '@/lib/agents'
import {
  buildSystemPromptFromDesign,
  stripStepPrefix,
  type AgentDesign,
  type AgentFactoryInput,
} from './agent-factory-shared'

export { DOMAIN_SUGGESTIONS, SCENARIO_SUGGESTIONS } from './agent-factory-shared'
export type { AgentDesign, AgentFactoryInput } from './agent-factory-shared'

const logger = createNamedLogger('agent-factory')
const allowedTypes: AgentType[] = ['assistant', 'researcher', 'coder', 'analyst', 'creative', 'coordinator', 'supervisor', 'personal']
const recommendableSkills = ['deep-research', 'code-review', 'creative-writing', 'task-planning', 'summarizer', 'remember', 'fact-checker', 'doc-writer', 'data-scientist']

const systemPrompt = `你是 AI 智能体人格设计师。根据用户的想法、领域和场景，只输出 JSON。
字段必须完整：name、chineseName、color、vibe、type、temperature、role、description、coreMission、criticalRules、deliverables、workflow、successMetrics、communicationStyle、tags、recommendedSkills。
type 只能是 ${allowedTypes.join(',')}；temperature 在 0.1 到 1.5；criticalRules 必须包含不编造事实；recommendedSkills 只能从 ${recommendableSkills.join(',')} 中选择。数组字段各给出 3 到 5 项，workflow 给出 4 到 6 项。`

function extractJson(raw: string): string {
  const trimmed = raw.trim()
  try {
    JSON.parse(trimmed)
    return trimmed
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/)
    if (match) return match[0]
    throw new Error('模型未返回有效的智能体设计')
  }
}

function stringList(value: unknown, fallback: string[]): string[] {
  return Array.isArray(value) && value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).length > 0
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim())
    : fallback
}

function normalizeDesign(value: Partial<AgentDesign>, input: AgentFactoryInput): AgentDesign {
  const type = allowedTypes.includes(value.type as AgentType) ? value.type as AgentType : 'assistant'
  const temperature = typeof value.temperature === 'number' && value.temperature >= 0.1 && value.temperature <= 1.5
    ? Math.round(value.temperature * 100) / 100
    : 0.7
  const criticalRules = stringList(value.criticalRules, ['不编造事实', '保护用户隐私', '对高风险操作请求确认'])
  if (!criticalRules.some((rule) => /编造|虚构|事实/i.test(rule))) criticalRules.push('不编造事实，对不确定信息明确标注')

  return {
    name: typeof value.name === 'string' && value.name.trim() ? value.name.trim().slice(0, 40) : 'Nova',
    chineseName: typeof value.chineseName === 'string' && value.chineseName.trim() ? value.chineseName.trim().slice(0, 20) : '新辰',
    color: typeof value.color === 'string' ? value.color : 'emerald',
    vibe: typeof value.vibe === 'string' && value.vibe.trim() ? value.vibe.trim() : '为目标明确的任务提供可靠交付',
    type,
    temperature,
    role: typeof value.role === 'string' && value.role.trim() ? value.role.trim() : '专属任务智能体',
    description: typeof value.description === 'string' && value.description.trim() ? value.description.trim() : input.idea.trim(),
    coreMission: stringList(value.coreMission, ['理解任务目标', '制定可执行方案', '交付可验证结果']),
    criticalRules,
    deliverables: stringList(value.deliverables, ['结构化 Markdown 输出', '可执行建议', '风险与假设说明']),
    workflow: stringList(value.workflow, ['理解需求', '制定方案', '执行交付', '验证复盘']).map(stripStepPrefix),
    successMetrics: stringList(value.successMetrics, ['结果满足用户目标', '关键信息可追溯', '交付内容可执行']),
    communicationStyle: stringList(value.communicationStyle, ['清晰直接', '使用 Markdown', '承认不确定性']),
    tags: stringList(value.tags, ['定制智能体']),
    recommendedSkills: stringList(value.recommendedSkills, ['task-planning', 'remember']).filter((skill) => recommendableSkills.includes(skill)),
  }
}

export async function designAgent(input: AgentFactoryInput) {
  if (!input.idea?.trim()) throw new Error('请先描述智能体想法')
  const model = await resolveModel()
  const result = await chatCompletion([
    { role: 'system', content: systemPrompt },
    { role: 'user', content: JSON.stringify({ idea: input.idea.trim(), domain: input.domain?.trim(), scenario: input.scenario?.trim(), language: input.language ?? 'zh' }) },
  ], { model, temperature: 0.6 })

  try {
    const design = normalizeDesign(JSON.parse(extractJson(result.content || '')) as Partial<AgentDesign>, input)
    return { design, systemPrompt: buildSystemPromptFromDesign(design), tagsString: design.tags.join(',') }
  } catch (error) {
    logger.error('智能体人格生成失败', { error: (error as Error).message })
    throw new Error('智能体设计生成失败，请调整描述后重试')
  }
}
