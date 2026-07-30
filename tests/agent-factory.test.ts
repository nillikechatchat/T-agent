import { describe, expect, it } from 'vitest'
import { buildSystemPromptFromDesign, stripStepPrefix, type AgentDesign } from '@/lib/agent-factory-shared'

const design: AgentDesign = {
  name: 'Planor',
  chineseName: '策明',
  color: 'emerald',
  vibe: '将模糊目标转化为可验证计划',
  type: 'assistant',
  temperature: 0.6,
  role: '面向研发团队的计划智能体。',
  description: '负责拆解研发任务并跟踪交付。',
  coreMission: ['澄清目标', '产出计划', '验证结果'],
  criticalRules: ['不编造事实'],
  deliverables: ['任务清单'],
  workflow: ['步骤 1：澄清目标', '2. 制定计划'],
  successMetrics: ['计划可执行'],
  communicationStyle: ['结构清晰'],
  tags: ['研发'],
  recommendedSkills: ['task-planning'],
}

describe('agent factory shared helpers', () => {
  it('removes common workflow step prefixes', () => {
    expect(stripStepPrefix('步骤 1：澄清目标')).toBe('澄清目标')
    expect(stripStepPrefix('2. 制定计划')).toBe('制定计划')
  })

  it('builds a complete system prompt from the design', () => {
    const prompt = buildSystemPromptFromDesign(design)
    expect(prompt).toContain('# Planor · 策明')
    expect(prompt).toContain('1. 澄清目标')
    expect(prompt).toContain('不编造事实')
  })
})
