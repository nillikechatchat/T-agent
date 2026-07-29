import { afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db'
import { createTelemetryEvent } from '@/lib/otel-exporter'
import {
  DEFAULT_SAMPLING_POLICY,
  shouldSampleEvent,
  telemetryQueueLimits,
  processTelemetryExportJobs,
  toLangfuseBody,
  toOtlpJson,
} from '@/lib/telemetry-exporter'
import { validateTraceFilters } from '@/lib/observability-service'

describe('遥测导出队列', () => {
  const healthyEvent = createTelemetryEvent({
    traceId: 'trace-1', spanId: 'span-1', kind: 'workflow.node', startTime: 1, endTime: 2,
    attributes: { 't_agent.workflow.id': 'workflow-1' },
  })

  it('将规范化事件转换为 OTLP 与 Langfuse 批次，并保留稳定事件标识', () => {
    expect(toOtlpJson([healthyEvent]).resourceSpans[0].scopeSpans[0].spans[0]).toMatchObject({
      traceId: 'trace-1', spanId: 'span-1', name: 'workflow.node',
    })
    expect(toLangfuseBody([healthyEvent]).batch[0]).toMatchObject({ id: healthyEvent.eventId, type: 'span-create' })
  })

  it('对健康请求应用策略采样，并完整保留异常事件', () => {
    expect(shouldSampleEvent(healthyEvent, { ...DEFAULT_SAMPLING_POLICY, successSampleRate: 0.1 }, () => 0.05)).toBe(true)
    expect(shouldSampleEvent(healthyEvent, { ...DEFAULT_SAMPLING_POLICY, successSampleRate: 0.1 }, () => 0.5)).toBe(false)
    expect(shouldSampleEvent({ ...healthyEvent, status: 'failed' }, DEFAULT_SAMPLING_POLICY, () => 1)).toBe(true)
  })

  it('限制导出批次和内存缓冲容量', () => {
    expect(telemetryQueueLimits.MAX_BATCH_SIZE).toBe(100)
    expect(telemetryQueueLimits.MAX_BUFFER_SIZE).toBeGreaterThan(telemetryQueueLimits.MAX_BATCH_SIZE)
    expect(telemetryQueueLimits.RETRY_DELAYS_MS).toHaveLength(5)
  })
})

describe('导出负载与故障演练', () => {
  afterEach(() => vi.restoreAllMocks())

  it('在 30 秒目标内完成 100 条 Trace 的批次转换', () => {
    const events = Array.from({ length: 100 }, (_, index) => createTelemetryEvent({
      traceId: `trace-${index}`, spanId: `span-${index}`, kind: 'agent.run', startTime: index, endTime: index + 1,
    }))
    const startedAt = performance.now()
    const payload = toOtlpJson(events)
    expect(performance.now() - startedAt).toBeLessThan(30_000)
    expect(payload.resourceSpans[0].scopeSpans[0].spans).toHaveLength(100)
  })

  it('在 Collector 断连时将任务保留为可退避重试状态', async () => {
    const event = createTelemetryEvent({ traceId: 'trace-outage', spanId: 'span-outage', kind: 'mcp.call', startTime: 1, endTime: 2 })
    vi.mocked(db.telemetryExportJob.findMany).mockResolvedValue([{
      id: 'job-1', target: 'otlp', payloadJson: JSON.stringify([event]), attempts: 0,
    }] as never)
    vi.mocked(db.telemetryExportJob.update).mockResolvedValue({} as never)
    vi.stubEnv('OTEL_EXPORTER_OTLP_ENDPOINT', 'https://collector.example.test')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('collector unavailable')))

    await expect(processTelemetryExportJobs(new Date(0))).resolves.toEqual({ processed: 1, deadLetters: 0 })
    expect(db.telemetryExportJob.update).toHaveBeenLastCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'pending', attempts: 1 }),
    }))
  })
})

describe('遥测查询筛选', () => {
  it('拒绝敏感字段并保留允许筛选字段', () => {
    expect(validateTraceFilters(['agentId', 'status'])).toEqual([])
    expect(validateTraceFilters(['authorization', 'tool.args_summary'])).toEqual(['authorization', 'tool.args_summary'])
  })
})
