import type { AgentType } from '@/lib/agents'

export interface AgentFactoryInput {
  idea: string
  domain?: string
  scenario?: string
  language?: 'zh' | 'en'
}

export interface AgentDesign {
  name: string
  chineseName: string
  color: string
  vibe: string
  type: AgentType
  temperature: number
  role: string
  description: string
  coreMission: string[]
  criticalRules: string[]
  deliverables: string[]
  workflow: string[]
  successMetrics: string[]
  communicationStyle: string[]
  tags: string[]
  recommendedSkills: string[]
}

export const DOMAIN_SUGGESTIONS = [
  { id: 'software-dev', label: '软件开发' },
  { id: 'ecommerce', label: '电商运营' },
  { id: 'education', label: '教育学习' },
  { id: 'healthcare', label: '医疗健康' },
  { id: 'finance', label: '金融财税' },
  { id: 'marketing', label: '市场营销' },
  { id: 'legal', label: '法律合规' },
  { id: 'data', label: '数据分析' },
]

export const SCENARIO_SUGGESTIONS = [
  { id: 'daily-assistant', label: '日常问答助手' },
  { id: 'content-generation', label: '内容生成' },
  { id: 'code-writing', label: '代码编写与审查' },
  { id: 'data-analysis', label: '数据分析与洞察' },
  { id: 'document-review', label: '文档审查' },
  { id: 'planning', label: '任务规划与拆解' },
  { id: 'research', label: '调研与信息整合' },
]

export function stripStepPrefix(step: string): string {
  return step
    .replace(/^\s*(?:步骤\s*)?\d+\s*[:：:.、)]\s*/u, '')
    .replace(/^\s*step\s*\d+\s*[:：:.]??\s*/iu, '')
    .trim()
}

export function buildSystemPromptFromDesign(design: AgentDesign): string {
  const list = (items: string[]) => items.map((item) => `- ${item}`).join('\n')
  const workflow = design.workflow
    .map(stripStepPrefix)
    .filter(Boolean)
    .map((item, index) => `${index + 1}. ${item}`)
    .join('\n')

  return `# ${design.name} · ${design.chineseName}

> ${design.vibe}

## 角色定位

${design.role}

## 核心使命

${list(design.coreMission)}

## 关键规则

${list(design.criticalRules)}

## 典型交付物

${list(design.deliverables)}

## 标准工作流

${workflow}

## 沟通风格

${list(design.communicationStyle)}

## 成功指标

${list(design.successMetrics)}

## 行为准则

- 严格遵守关键规则并保护用户隐私
- 信息不足时主动澄清
- 对不确定内容明确标注
- 使用 Markdown 结构化输出`
}
