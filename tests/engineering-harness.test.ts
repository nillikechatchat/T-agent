import {
  advanceEngineeringFlow,
  buildSubagentContractPrompt,
  createEngineeringFlow,
  evaluateTurnHarness,
  recordEngineeringEvidence,
} from '@/lib/engineering-harness'
import { planWorkflowExecutionLayers, validateWorkflowGraph } from '@/lib/workflow-engine'
import { describe, expect, it } from 'vitest'

describe('Engineering harness', () => {
  it('requires independent artifact and tool event evidence before advancing', () => {
    const flow = createEngineeringFlow('standard')
    expect(() => advanceEngineeringFlow(flow)).toThrow('缺少双通道证据')

    const evidenced = recordEngineeringEvidence(flow, 'requirements', {
      artifact: '.monkeycode/specs/example/requirements.md',
      event: 'feature-design:requirements-written',
    }, '2026-07-29T00:00:00.000Z')
    expect(advanceEngineeringFlow(evidenced).stage).toBe('design')
  })

  it('uses the lightweight implementation path for low-risk work', () => {
    expect(createEngineeringFlow('low').stage).toBe('implementation')
  })

  it('plans DAG wavefront layers via MoonBit for parallel agent fan-out', () => {
    const nodes = [{ id: 'start' }, { id: 'agentA' }, { id: 'agentB' }, { id: 'summary' }]
    const edges = [
      { from: 'start', to: 'agentA' },
      { from: 'start', to: 'agentB' },
      { from: 'agentA', to: 'summary' },
      { from: 'agentB', to: 'summary' },
    ]
    expect(validateWorkflowGraph(nodes, edges)).toBeNull()
    const plan = planWorkflowExecutionLayers(nodes, edges)
    expect(plan.valid).toBe(true)
    expect(plan.layers.map((layer) => layer.map((n) => n.id))).toEqual([
      ['start'],
      ['agentA', 'agentB'],
      ['summary'],
    ])
  })

  it('builds structured subagent invocation contract and evaluates turn harness automatically', () => {
    const contract = buildSubagentContractPrompt({
      parentAgentName: '主控智能体',
      subagentType: 'researcher',
      task: '调研多智能体 DAG 并行编排趋势',
    })
    expect(contract).toContain('【子智能体调用契约 · 角色：researcher】')
    expect(contract).toContain('执行边界：')
    expect(contract).toContain('验收标准：')

    const evaluated = evaluateTurnHarness({
      userInput: '请帮我排查数据库 500 报错并修复 schema',
      reply: '已定位缺失列并通过增量迁移修复完毕，所有接口均已恢复 200 OK。',
      toolResults: [{ name: 'read_file', success: true, output: 'schema synced' }],
      verificationScore: 1.0,
      verificationValid: true,
    })
    expect(evaluated.category).toBe('debugging')
    expect(evaluated.feedback).toBe('positive')
    expect(evaluated.flow.stage).toBe('complete')
  })
})
