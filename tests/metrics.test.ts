import { describe, it, expect, beforeEach } from 'vitest'
import { getMetrics, recordLlmCall, resetMetrics, performHealthCheck } from '@/lib/metrics'

describe('应用指标采集', () => {
  beforeEach(() => {
    resetMetrics()
  })

  it('初始指标状态应为零', () => {
    const m = getMetrics()
    expect(m.requestCount).toBe(0)
    expect(m.errorCount).toBe(0)
    expect(m.llmCallCount).toBe(0)
    expect(m.llmErrorCount).toBe(0)
    expect(m.llmTokenSum).toBe(0)
    expect(m.llmDurationSum).toBe(0)
    expect(m.llmErrorRate).toBe(0)
    expect(m.avgLlmTokens).toBe(0)
    expect(m.avgLlmDuration).toBe(0)
    expect(m.uptime).toBeGreaterThanOrEqual(0)
    expect(m.memoryUsage).toBeDefined()
  })

  it('recordLlmCall 应累加成功调用', () => {
    recordLlmCall({ duration: 120, tokens: 150, model: 'gpt-4o', success: true })
    recordLlmCall({ duration: 80, tokens: 50, model: 'gpt-4o-mini', success: true })

    const m = getMetrics()
    expect(m.llmCallCount).toBe(2)
    expect(m.llmErrorCount).toBe(0)
    expect(m.llmTokenSum).toBe(200)
    expect(m.llmDurationSum).toBe(200)
    expect(m.avgLlmTokens).toBe(100)
    expect(m.avgLlmDuration).toBe(100)
    expect(m.llmModelCounts).toEqual({ 'gpt-4o': 1, 'gpt-4o-mini': 1 })
  })

  it('recordLlmCall 应记录失败调用并计算错误率', () => {
    recordLlmCall({ duration: 100, tokens: 80, model: 'gpt-4o', success: true })
    recordLlmCall({ duration: 200, tokens: 120, model: 'gpt-4o', success: false })
    recordLlmCall({ duration: 50, tokens: 30, model: 'gpt-4o', success: false })

    const m = getMetrics()
    expect(m.llmCallCount).toBe(3)
    expect(m.llmErrorCount).toBe(2)
    expect(m.llmErrorRate).toBeCloseTo(2 / 3)
  })

  it('resetMetrics 应清空所有指标', () => {
    recordLlmCall({ duration: 100, tokens: 80, model: 'gpt-4o', success: true })
    resetMetrics()
    const m = getMetrics()
    expect(m.llmCallCount).toBe(0)
    expect(m.llmModelCounts).toEqual({})
  })

  it('performHealthCheck 应返回健康检查结果', async () => {
    const result = await performHealthCheck()
    expect(result.status).toBeDefined()
    expect(result.checks.database).toBeDefined()
    expect(result.checks.memory).toBeDefined()
    expect(result.checks.uptime).toBeDefined()
    expect(result.version).toBeDefined()
    expect(result.timestamp).toBeDefined()
  })
})
