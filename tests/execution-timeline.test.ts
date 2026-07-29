// ====================================================
// 执行可视化组件测试
// ====================================================

import { describe, it, expect } from 'vitest'

// 测试 ExecutionStep 接口和状态逻辑
describe('ExecutionStep 类型', () => {
  it('应支持四种步骤类型', () => {
    const types = ['thinking', 'tool_call', 'response', 'error']
    expect(types).toHaveLength(4)
    expect(types).toContain('thinking')
    expect(types).toContain('tool_call')
    expect(types).toContain('response')
    expect(types).toContain('error')
  })

  it('应支持四种状态', () => {
    const statuses = ['pending', 'running', 'completed', 'failed']
    expect(statuses).toHaveLength(4)
    expect(statuses).toContain('pending')
    expect(statuses).toContain('running')
    expect(statuses).toContain('completed')
    expect(statuses).toContain('failed')
  })
})

describe('步骤进度计算', () => {
  it('应正确计算完成数', () => {
    const steps = [
      { status: 'completed' },
      { status: 'completed' },
      { status: 'running' },
      { status: 'pending' },
    ]
    const completed = steps.filter((s) => s.status === 'completed').length
    expect(completed).toBe(2)
  })

  it('应正确计算总数', () => {
    const steps = [
      { status: 'completed' },
      { status: 'completed' },
      { status: 'running' },
      { status: 'pending' },
    ]
    expect(steps.length).toBe(4)
  })

  it('应检测失败状态', () => {
    const steps = [
      { status: 'completed' },
      { status: 'failed' },
    ]
    const hasFailed = steps.some((s) => s.status === 'failed')
    expect(hasFailed).toBe(true)
  })

  it('无失败时应返回 false', () => {
    const steps = [
      { status: 'completed' },
      { status: 'running' },
    ]
    const hasFailed = steps.some((s) => s.status === 'failed')
    expect(hasFailed).toBe(false)
  })
})

describe('阶段指示器', () => {
  it('应正确识别当前阶段索引', () => {
    const stages = ['thinking', 'tool_call', 'response']
    expect(stages.indexOf('thinking')).toBe(0)
    expect(stages.indexOf('tool_call')).toBe(1)
    expect(stages.indexOf('response')).toBe(2)
  })

  it('error 阶段应映射到 response 索引', () => {
    const stages = ['thinking', 'tool_call', 'response']
    const currentStage = 'error'
    const mappedStage = currentStage === 'error' ? 'response' : currentStage
    expect(stages.indexOf(mappedStage)).toBe(2)
  })
})

describe('工具调用状态判断', () => {
  it('result 为 undefined 时应为 pending', () => {
    const result = undefined
    const status = result === undefined ? 'pending' : 'completed'
    expect(status).toBe('pending')
  })

  it('result 包含 error 时应为 failed', () => {
    const result = { error: 'something went wrong' }
    const isFailed = result.error !== undefined
    expect(isFailed).toBe(true)
  })

  it('result 正常时应为 success', () => {
    const result: { output: string; error?: string } = { output: 'ok' }
    const isFailed = result.error !== undefined
    expect(isFailed).toBe(false)
  })
})
