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
import { createTraceContext, getTraceContext } from '@/lib/trace-context'
import { scheduleTelemetryExport } from '@/lib/telemetry-exporter'
import { createHash } from 'crypto'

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

export type TelemetrySpanKind =
  | 'http.server'
  | 'agent.run'
  | 'llm.completion'
  | 'workflow.node'
  | 'tool.execute'
  | 'rag.retrieve'
  | 'mcp.call'
  | 'a2a.call'

export type SpanKind = TelemetrySpanKind | 'hermes.chat' | 'memory.recall'
export type TelemetryStatus = 'running' | 'completed' | 'failed' | 'cancelled' | 'timed_out'

export interface TelemetryError {
  category: string
  message: string
}

export interface SensitiveValueSummary {
  redacted: true
  length: number
  sha256: string
}

export interface TelemetryEvent {
  eventId: string
  traceId: string
  spanId: string
  parentSpanId?: string
  kind: TelemetrySpanKind
  status: TelemetryStatus
  startTime: number
  endTime?: number
  resource: Record<string, unknown>
  attributes: Record<string, unknown>
  error?: TelemetryError
}

export interface CreateTelemetryEventInput {
  traceId: string
  spanId?: string
  parentSpanId?: string
  kind: SpanKind
  status?: TelemetryStatus
  startTime?: number
  endTime?: number
  resource?: Record<string, unknown>
  attributes?: Record<string, unknown>
  error?: TelemetryError
}

export interface OtelHerTrace {
  traceId: string
  rootSpanId: string
  agentId: string
  userId: string
  input: string
  startTime: number
  activeSpanIds: Set<string>
  events?: TelemetryEvent[]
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

const SENSITIVE_ATTRIBUTE_PATTERN = /(?:api[_-]?key|authorization|cookie|password|secret|credential|email|phone|address|ssn|social[_-]?security|enduser\.id)/i
const SENSITIVE_TOKEN_PATTERN = /(?:^|[._-])(?:token|bearer)(?:$|[._-])|(?:access|refresh|id)token$/i
const SUMMARY_ATTRIBUTE_NAMES = new Set([
  'input',
  'output',
  'prompt',
  'completion',
  'rag.query',
  'tool.args_summary',
  'tool.result_summary',
])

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

function createEventId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

function serializeTelemetryValue(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value)
  } catch {
    return '[unserializable]'
  }
}

function shouldSummarizeAttribute(key: string): boolean {
  const normalizedKey = key.toLowerCase()
  return SENSITIVE_ATTRIBUTE_PATTERN.test(normalizedKey) ||
    SENSITIVE_TOKEN_PATTERN.test(normalizedKey) ||
    SUMMARY_ATTRIBUTE_NAMES.has(normalizedKey)
}

function summarizeSensitiveValue(value: unknown): SensitiveValueSummary {
  const serialized = serializeTelemetryValue(value)
  return {
    redacted: true,
    length: serialized.length,
    sha256: createHash('sha256').update(serialized).digest('hex'),
  }
}

function sanitizeTelemetryValue(key: string, value: unknown): unknown {
  if (shouldSummarizeAttribute(key)) return summarizeSensitiveValue(value)
  if (Array.isArray(value)) return value.map(item => sanitizeTelemetryValue(key, item))
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([nestedKey, nestedValue]) => [nestedKey, sanitizeTelemetryValue(nestedKey, nestedValue)])
    )
  }
  return value
}

export function sanitizeTelemetryAttributes(attributes: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(attributes).map(([key, value]) => [key, sanitizeTelemetryValue(key, value)])
  )
}

export function normalizeSpanKind(kind: SpanKind): TelemetrySpanKind {
  if (kind === 'hermes.chat') return 'agent.run'
  if (kind === 'memory.recall') return 'rag.retrieve'
  return kind
}

export function createTelemetryEvent(input: CreateTelemetryEventInput): TelemetryEvent {
  const startTime = input.startTime ?? Date.now()
  return {
    eventId: createEventId('telemetry'),
    traceId: input.traceId,
    spanId: input.spanId ?? createEventId('span'),
    ...(input.parentSpanId && { parentSpanId: input.parentSpanId }),
    kind: normalizeSpanKind(input.kind),
    status: input.status ?? (input.endTime !== undefined ? 'completed' : 'running'),
    startTime,
    ...(input.endTime !== undefined && { endTime: input.endTime }),
    resource: sanitizeTelemetryAttributes(input.resource ?? {}),
    attributes: sanitizeTelemetryAttributes(input.attributes ?? {}),
    ...(input.error && { error: input.error }),
  }
}

export function completeTelemetryEvent(
  event: TelemetryEvent,
  status: Exclude<TelemetryStatus, 'running'> = 'completed',
  error?: TelemetryError,
  endTime = Date.now(),
): TelemetryEvent {
  return {
    ...event,
    status,
    endTime,
    ...(error && { error }),
  }
}

export function mapTelemetryAttributes(kind: SpanKind, props: Record<string, unknown>): Record<string, unknown> {
  const normalizedKind = normalizeSpanKind(kind)
  const base: Record<string, unknown> = {
    't_agent.span.kind': normalizedKind,
    'gen_ai.system': 't-agent',
  }

  if (normalizedKind === 'http.server') {
    Object.assign(base, {
      'http.request.method': props.method,
      'url.path': props.path,
      'http.response.status_code': props.statusCode,
    })
  }

  if (normalizedKind === 'agent.run') {
    Object.assign(base, {
      't_agent.agent.id': props.agentId,
      't_agent.operation.name': props.operationName || 'agent.run',
    })
  }

  if (normalizedKind === 'llm.completion') {
    Object.assign(base, {
      'gen_ai.operation.name': 'chat',
      'gen_ai.request.model': props.model,
      'gen_ai.request.temperature': props.temperature,
      'gen_ai.usage.input_tokens': props.inputTokens,
      'gen_ai.usage.output_tokens': props.outputTokens,
      'gen_ai.response.finish_reason': props.finishReason || 'stop',
      'cost.usd': props.cost || 0,
    })
  }

  if (normalizedKind === 'tool.execute') {
    Object.assign(base, {
      'tool.name': props.toolName,
      'tool.args_summary': props.argsSummary,
      'tool.result_summary': props.resultSummary,
      'tool.duration_ms': props.duration,
      'tool.error': props.error || null,
    })
  }

  if (normalizedKind === 'rag.retrieve') {
    Object.assign(base, {
      'rag.query': props.query,
      'rag.sources': props.sources,
      'rag.results_count': props.resultsCount,
      'rag.top_relevance': props.topRelevance,
      'rag.cross_validated': props.crossValidated || false,
    })
  }

  return sanitizeTelemetryAttributes(base)
}

function createTelemetryResource(trace: OtelHerTrace): Record<string, unknown> {
  return {
    'service.name': 't-agent',
    't_agent.agent.id': trace.agentId,
    'enduser.id': trace.userId,
  }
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
    const requestContext = getTraceContext()
    const traceContext = requestContext ?? createTraceContext()
    const rootStartTime = Date.now()
    const rootEvent = createTelemetryEvent({
      traceId: traceContext.traceId,
      spanId: requestContext ? undefined : traceContext.spanId,
      parentSpanId: requestContext?.spanId,
      kind: 'agent.run',
      startTime: rootStartTime,
      resource: {
        'service.name': 't-agent',
        't_agent.agent.id': agentId,
        'enduser.id': userId,
      },
      attributes: mapTelemetryAttributes('agent.run', {
        agentId,
        operationName: 'hermes.chat',
      }),
    })

    if (!this.config.enabled || Math.random() > this.config.sampleRate) {
      startTrace(agentId, userId, input, traceContext.traceId)
      return {
        traceId: traceContext.traceId,
        rootSpanId: rootEvent.spanId,
        agentId,
        userId,
        input,
        startTime: rootStartTime,
        activeSpanIds: new Set(),
        events: [rootEvent],
      }
    }

    const traceId = startTrace(agentId, userId, input, traceContext.traceId)
    const otelTrace: OtelHerTrace = {
      traceId,
      rootSpanId: rootEvent.spanId,
      agentId,
      userId,
      input: input.slice(0, 2000),
      startTime: rootStartTime,
      activeSpanIds: new Set(),
      events: [rootEvent],
    }
    this.activeOtelTraces.set(traceId, otelTrace)

    addSpan(traceId, {
      spanId: rootEvent.spanId,
      parentSpanId: rootEvent.parentSpanId,
      type: 'agent',
      name: rootEvent.kind,
      startTime: rootEvent.startTime,
      attributes: rootEvent.attributes,
    })

    return otelTrace
  }

  addSpan(
    trace: OtelHerTrace,
    kind: SpanKind,
    props: Record<string, unknown>,
    endTimeMs?: number,
    status: Exclude<TelemetryStatus, 'running'> = 'completed',
    error?: TelemetryError,
  ): string {
    if (!this.config.enabled) {
      return `span_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
    }

    const duration = typeof props.duration === 'number' && props.duration > 0 ? props.duration : 0
    const startTime = endTimeMs === undefined ? Date.now() : endTimeMs - duration
    const runningEvent = createTelemetryEvent({
      traceId: trace.traceId,
      parentSpanId: trace.rootSpanId,
      kind,
      startTime,
      resource: createTelemetryResource(trace),
      attributes: mapTelemetryAttributes(kind, props),
    })
    const spanEvent = endTimeMs === undefined
      ? runningEvent
      : completeTelemetryEvent(runningEvent, status, error, endTimeMs)
    const spanType = spanEvent.kind === 'llm.completion' ? 'llm'
      : spanEvent.kind === 'tool.execute' ? 'tool'
      : 'agent'

    addSpan(trace.traceId, {
      spanId: spanEvent.spanId,
      parentSpanId: spanEvent.parentSpanId,
      type: spanType as TraceSpan['type'],
      name: spanEvent.kind,
      startTime: spanEvent.startTime,
      endTime: spanEvent.endTime,
      attributes: spanEvent.attributes,
    })

    trace.activeSpanIds.add(spanEvent.spanId)
    trace.events?.push(spanEvent)
    return spanEvent.spanId
  }

  async traceLLMCall(
    trace: OtelHerTrace,
    model: string,
    inputTokens: number,
    outputTokens: number,
    duration: number,
    finishReason?: string,
    optimization?: { inputEstimated: number; baselineInputEstimated: number; policyVersion: number },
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
      duration,
      ...(optimization ? {
        'gen_ai.token_optimization.input_estimated': optimization.inputEstimated,
        'gen_ai.token_optimization.saved_tokens': Math.max(0, optimization.baselineInputEstimated - optimization.inputEstimated),
        'gen_ai.token_optimization.policy_version': optimization.policyVersion,
      } : {}),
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
    }, Date.now(), error ? 'failed' : 'completed', error ? {
      category: 'tool_error',
      message: error.message,
    } : undefined)
  }

  async traceRagRetrieve(
    trace: OtelHerTrace,
    query: string,
    sources: string[],
    resultsCount: number,
    topRelevance: number,
    crossValidated: boolean,
    duration = 0,
  ): Promise<void> {
    if (!this.config.enabled) return

    this.addSpan(trace, 'rag.retrieve', {
      query: query.slice(0, 300),
      sources: sources.join(','),
      resultsCount,
      topRelevance,
      crossValidated,
      duration,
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
      const terminalStatus: Exclude<TelemetryStatus, 'running'> = status === 'running' ? 'completed' : status
      const events = (trace.events || []).map((event) => event.spanId === trace.rootSpanId
        ? completeTelemetryEvent(event, terminalStatus, undefined, Date.now())
        : event)
      scheduleTelemetryExport(events, this.config.langfusePublicKey && this.config.langfuseSecretKey ? ['otlp', 'langfuse'] : ['otlp'])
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
