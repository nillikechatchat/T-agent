// ====================================================
// OTel/Langfuse 全链路可观测性导出器
// 包装现有 observability.ts 内存追踪，新增：
// 1. OpenTelemetry GenAI 语义约定属性
// 2. Langfuse 可选导出（HTTP API）
// 3. 结构化 Span 管理（hermes.chat / llm.completion / tool.execute / rag.retrieve）
// 4. Token 成本告警（> 100K 单次对话）
// ====================================================

import { startTrace, addSpan, endTrace, type TraceSpan, type TraceStatus } from '@/lib/observability'
import { calculateCost, getModelPricing, type ModelPricingInfo } from '@/lib/models'
import { logger } from '@/lib/logger'

// ====================================================
// 类型定义
// ====================================================

export interface TraceConfig {
  enabled: boolean
  langfusePublicKey?: string
  langfuseSecretKey?: string
  langfuseHost?: string
  sampleRate: number
  exportToOTelCollector?: string
  costAlertThreshold?: number
}

export type SpanKind = 'hermes.chat' | 'llm.completion' | 'tool.execute' | 'rag.retrieve' | 'memory.recall'

export interface OtelHerTrace {
  traceId: string
  agentId: string
  userId: string
  input: string
  startTime: number
  activeSpanIds: Set<string>
}

export interface SpanResult {
  spanId: string
  name: string
  attributes: Record<string, unknown>
  startTime: number
  endTime: number
  duration: number
  error?: string
}

export interface LangfuseIngestionBody {
  batch: Array<{
    id: string
    timestamp: string
    name: string
    userId?: string
    input?: string
    output?: string
    metadata?: Record<string, unknown>
    observations: Array<{
      id: string
      traceId: string
      name: string
      startTime: string
      endTime?: string
      type: string
      input?: string
      output?: string
      metadata?: Record<string, unknown>
      usage?: {
        input?: number
        output?: number
        total?: number
        unit?: string
      }
      level?: string
      statusMessage?: string
    }>
  }>
  metadata?: {
    batch_size: number
    source: string
  }
}

// ====================================================
// Token 成本计算（价格 per 1M tokens）
// ====================================================

const DEFAULT_PRICING: Record<string, ModelPricingInfo> = {
  'deepseek-chat': { input: 2, output: 8, currency: 'CNY', source: 'db' },
  'deepseek-reasoner': { input: 4, output: 16, currency: 'CNY', source: 'db' },
  'gpt-4o': { input: 2.5, output: 10, currency: 'USD', source: 'db' },
  'gpt-4o-mini': { input: 0.15, output: 0.6, currency: 'USD', source: 'db' },
  'claude-sonnet-4-20250514': { input: 3, output: 15, currency: 'USD', source: 'db' },
}

async function resolvePricing(model: string): Promise<ModelPricingInfo> {
  const dbPricing = await getModelPricing(model).catch(() => null)
  if (dbPricing) return dbPricing

  for (const [key, value] of Object.entries(DEFAULT_PRICING)) {
    if (model === key || model.startsWith(`${key}-`)) return value
  }
  return { input: 1, output: 4, currency: 'USD', source: 'db' }
}

// ====================================================
// OTEL 语义约定属性构建
// ====================================================

function genAiAttributes(kind: SpanKind, props: Record<string, unknown>): Record<string, unknown> {
  const base: Record<string, unknown> = {
    'gen_ai.operation.name': kind,
    'gen_ai.system': 't-agent',
  }

  if (kind === 'llm.completion') {
    Object.assign(base, {
      'gen_ai.request.model': props.model,
      'gen_ai.request.temperature': props.temperature,
      'gen_ai.usage.input_tokens': props.inputTokens,
      'gen_ai.usage.output_tokens': props.outputTokens,
      'gen_ai.response.finish_reason': props.finishReason || 'stop',
      'cost.usd': props.cost || 0,
    })
  }

  if (kind === 'tool.execute') {
    Object.assign(base, {
      'tool.name': props.toolName,
      'tool.args_summary': props.argsSummary,
      'tool.result_summary': props.resultSummary,
      'tool.duration_ms': props.duration,
      'tool.error': props.error || null,
    })
  }

  if (kind === 'rag.retrieve') {
    Object.assign(base, {
      'rag.query': props.query,
      'rag.sources': props.sources,
      'rag.results_count': props.resultsCount,
      'rag.top_relevance': props.topRelevance,
      'rag.cross_validated': props.crossValidated || false,
    })
  }

  return base
}

// ====================================================
// TraceManager 核心类
// ====================================================

class TraceManager {
  private config: TraceConfig = {
    enabled: true,
    sampleRate: 1.0,
    costAlertThreshold: 100_000,
  }
  private activeOtelTraces = new Map<string, OtelHerTrace>()

  configure(config: Partial<TraceConfig>): void {
    this.config = { ...this.config, ...config }
  }

  getConfig(): Readonly<TraceConfig> {
    return this.config
  }

  startAgentTrace(agentId: string, userId: string, input: string): OtelHerTrace {
    if (!this.config.enabled || Math.random() > this.config.sampleRate) {
      const traceId = startTrace(agentId, userId, input)
      return { traceId, agentId, userId, input, startTime: Date.now(), activeSpanIds: new Set() }
    }

    const traceId = startTrace(agentId, userId, input)
    const otelTrace: OtelHerTrace = {
      traceId,
      agentId,
      userId,
      input: input.slice(0, 2000),
      startTime: Date.now(),
      activeSpanIds: new Set(),
    }
    this.activeOtelTraces.set(traceId, otelTrace)

    addSpan(traceId, {
      type: 'agent',
      name: 'hermes.chat',
      startTime: otelTrace.startTime,
      attributes: genAiAttributes('hermes.chat', {
        model: 'unknown',
        temperature: 0.7,
      }),
    })

    return otelTrace
  }

  addSpan(trace: OtelHerTrace, kind: SpanKind, props: Record<string, unknown>, endTimeMs?: number): string {
    if (!this.config.enabled) {
      return `span_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    }

    const spanId = `span_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    const spanType = kind === 'llm.completion' ? 'llm'
      : kind === 'tool.execute' ? 'tool'
      : 'agent'

    addSpan(trace.traceId, {
      spanId,
      type: spanType as TraceSpan['type'],
      name: kind,
      startTime: Date.now(),
      endTime: endTimeMs,
      attributes: genAiAttributes(kind, props),
    })

    trace.activeSpanIds.add(spanId)
    return spanId
  }

  async traceLLMCall(
    trace: OtelHerTrace,
    model: string,
    inputTokens: number,
    outputTokens: number,
    duration: number,
    finishReason?: string,
  ): Promise<void> {
    if (!this.config.enabled) return

    const pricing = await resolvePricing(model)
    const cost = calculateCost(inputTokens, outputTokens, pricing.input, pricing.output)
    const spanProps: Record<string, unknown> = {
      model,
      temperature: 0.7,
      inputTokens,
      outputTokens,
      finishReason,
      cost,
    }

    const endTime = Date.now()
    this.addSpan(trace, 'llm.completion', spanProps, endTime)

    const totalTokens = inputTokens + outputTokens
    if (totalTokens > (this.config.costAlertThreshold || 100_000)) {
      logger.warn('Token 成本告警', {
        traceId: trace.traceId,
        agentId: trace.agentId,
        totalTokens,
        cost,
        threshold: this.config.costAlertThreshold,
      })
    }
  }

  async traceToolCall(
    trace: OtelHerTrace,
    toolName: string,
    args: Record<string, unknown>,
    result: string,
    duration: number,
    error?: Error,
  ): Promise<void> {
    if (!this.config.enabled) return

    this.addSpan(trace, 'tool.execute', {
      toolName,
      argsSummary: JSON.stringify(args).slice(0, 200),
      resultSummary: result.slice(0, 500),
      duration,
      error: error?.message || null,
    }, Date.now())
  }

  async traceRagRetrieve(
    trace: OtelHerTrace,
    query: string,
    sources: string[],
    resultsCount: number,
    topRelevance: number,
    crossValidated: boolean,
  ): Promise<void> {
    if (!this.config.enabled) return

    this.addSpan(trace, 'rag.retrieve', {
      query: query.slice(0, 300),
      sources: sources.join(','),
      resultsCount,
      topRelevance,
      crossValidated,
    }, Date.now())
  }

  async endAgentTrace(
    trace: OtelHerTrace,
    output: string,
    status: TraceStatus = 'completed',
  ): Promise<void> {
    this.activeOtelTraces.delete(trace.traceId)

    try {
      await endTrace(trace.traceId, output, status)
    } catch (e) {
      logger.error('Trace 结束失败', { traceId: trace.traceId, error: (e as Error).message })
    }

    if (this.config.langfusePublicKey && this.config.langfuseSecretKey) {
      this.exportToLangfuse(trace.traceId).catch((e) =>
        logger.warn('Langfuse 导出失败', { traceId: trace.traceId, error: (e as Error).message })
      )
    }
  }

  private async exportToLangfuse(traceId: string): Promise<void> {
    const { db } = await import('@/lib/db')
    const dbTrace = await db.observabilityTrace.findUnique({ where: { traceId } })

    if (!dbTrace) return

    const spans: TraceSpan[] = typeof dbTrace.spans === 'string'
      ? JSON.parse(dbTrace.spans as string)
      : (dbTrace.spans as unknown as TraceSpan[])

    const host = this.config.langfuseHost || 'https://cloud.langfuse.com'
    const auth = Buffer.from(
      `${this.config.langfusePublicKey}:${this.config.langfuseSecretKey}`
    ).toString('base64')

    const body: LangfuseIngestionBody = {
      batch: [{
        id: traceId,
        timestamp: new Date(dbTrace.createdAt).toISOString(),
        name: 'hermes.chat',
        userId: (dbTrace as { userId?: string }).userId || '',
        input: (dbTrace as { input?: string }).input || '',
        output: (dbTrace as { output?: string }).output || '',
        metadata: {
          agentId: (dbTrace as { agentId?: string }).agentId,
          duration: (dbTrace as { duration?: number }).duration,
          totalTokens: (dbTrace as { totalTokens?: number }).totalTokens,
          totalCost: (dbTrace as { totalCost?: number }).totalCost,
          status: (dbTrace as { status?: string }).status,
        },
        observations: spans.map((s) => ({
          id: s.spanId,
          traceId,
          name: s.name,
          startTime: new Date(s.startTime).toISOString(),
          endTime: s.endTime ? new Date(s.endTime).toISOString() : undefined,
          type: s.type === 'llm' ? 'GENERATION' : s.type === 'tool' ? 'SPAN' : 'SPAN',
          metadata: s.attributes,
          usage: s.attributes['gen_ai.usage.input_tokens']
            ? {
                input: s.attributes['gen_ai.usage.input_tokens'] as number,
                output: s.attributes['gen_ai.usage.output_tokens'] as number,
                total: (s.attributes['gen_ai.usage.input_tokens'] as number || 0) +
                       (s.attributes['gen_ai.usage.output_tokens'] as number || 0),
                unit: 'TOKENS',
              }
            : undefined,
          level: s.attributes['tool.error'] ? 'ERROR' : 'DEFAULT',
          statusMessage: s.attributes['tool.error'] as string || undefined,
        })),
      }],
      metadata: {
        batch_size: 1,
        source: 't-agent',
      },
    }

    const response = await fetch(`${host}/api/public/ingestion`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Basic ${auth}`,
      },
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      throw new Error(`Langfuse ingestion failed: ${response.status} ${await response.text().catch(() => '')}`)
    }

    logger.info('Langfuse 导出成功', { traceId })
  }
}

// ====================================================
// 单例与导出
// ====================================================

let traceManager: TraceManager | null = null

export function getTraceManager(): TraceManager {
  if (!traceManager) {
    traceManager = new TraceManager()
  }
  return traceManager
}

export { TraceManager }
