import { describe, expect, it } from 'vitest'
import {
  completeTelemetryEvent,
  createTelemetryEvent,
  mapTelemetryAttributes,
  normalizeSpanKind,
  sanitizeTelemetryAttributes,
  TraceManager,
} from '@/lib/otel-exporter'
import { withTraceContext } from '@/lib/trace-context'

describe('Telemetry Event', () => {
  it('should create a running event with normalized legacy span kinds', () => {
    const event = createTelemetryEvent({
      traceId: 'trace-1',
      spanId: 'span-1',
      kind: 'hermes.chat',
      startTime: 100,
      resource: { 'service.name': 't-agent' },
    })

    expect(event).toMatchObject({
      traceId: 'trace-1',
      spanId: 'span-1',
      kind: 'agent.run',
      status: 'running',
      startTime: 100,
      resource: { 'service.name': 't-agent' },
    })
    expect(event.eventId).toMatch(/^telemetry_/)
  })

  it('should complete an event with a terminal status and error details', () => {
    const event = createTelemetryEvent({
      traceId: 'trace-1',
      spanId: 'span-1',
      kind: 'tool.execute',
      startTime: 100,
    })
    const completed = completeTelemetryEvent(event, 'failed', {
      category: 'tool_error',
      message: 'execution failed',
    }, 200)

    expect(event.status).toBe('running')
    expect(completed).toMatchObject({
      status: 'failed',
      endTime: 200,
      error: { category: 'tool_error', message: 'execution failed' },
    })
  })

  it('should map OpenTelemetry GenAI, HTTP, and agent attributes', () => {
    expect(mapTelemetryAttributes('llm.completion', {
      model: 'model-1',
      temperature: 0.3,
      inputTokens: 10,
      outputTokens: 20,
      finishReason: 'stop',
      cost: 0.01,
    })).toMatchObject({
      't_agent.span.kind': 'llm.completion',
      'gen_ai.operation.name': 'chat',
      'gen_ai.request.model': 'model-1',
      'gen_ai.usage.input_tokens': 10,
      'gen_ai.usage.output_tokens': 20,
    })
    expect(mapTelemetryAttributes('http.server', { method: 'POST', path: '/api/chat', statusCode: 200 }))
      .toMatchObject({
        'http.request.method': 'POST',
        'url.path': '/api/chat',
        'http.response.status_code': 200,
      })
    expect(mapTelemetryAttributes('agent.run', { agentId: 'agent-1' }))
      .toMatchObject({ 't_agent.agent.id': 'agent-1' })
  })

  it('should map tool and RAG operation attributes', () => {
    expect(mapTelemetryAttributes('tool.execute', {
      toolName: 'search',
      argsSummary: 'query=private input',
      resultSummary: 'private result',
      duration: 50,
      error: 'timeout',
    })).toMatchObject({
      'tool.name': 'search',
      'tool.duration_ms': 50,
      'tool.error': 'timeout',
      'tool.args_summary': { redacted: true },
      'tool.result_summary': { redacted: true },
    })
    expect(mapTelemetryAttributes('rag.retrieve', {
      query: 'private query',
      sources: 'knowledge-base',
      resultsCount: 3,
      topRelevance: 0.92,
      crossValidated: true,
    })).toMatchObject({
      'rag.query': { redacted: true },
      'rag.sources': 'knowledge-base',
      'rag.results_count': 3,
      'rag.top_relevance': 0.92,
      'rag.cross_validated': true,
    })
  })

  it('should keep standard span kinds unchanged', () => {
    expect(normalizeSpanKind('workflow.node')).toBe('workflow.node')
    expect(normalizeSpanKind('mcp.call')).toBe('mcp.call')
    expect(normalizeSpanKind('a2a.call')).toBe('a2a.call')
    expect(normalizeSpanKind('memory.recall')).toBe('rag.retrieve')
  })

  it('should replace sensitive and content attributes with length and hash summaries', () => {
    const secret = 'Bearer top-secret-token'
    const attributes = sanitizeTelemetryAttributes({
      authorization: secret,
      metadata: { apiKey: 'key-123', displayName: 'visible' },
      'tool.args_summary': { query: 'private input' },
      retries: 2,
    })

    expect(attributes.authorization).toMatchObject({ redacted: true, length: secret.length })
    expect((attributes.authorization as { sha256: string }).sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(attributes.metadata).toMatchObject({
      apiKey: { redacted: true, length: 7 },
      displayName: 'visible',
    })
    expect(attributes['tool.args_summary']).toMatchObject({ redacted: true, length: 25 })
    expect(attributes.retries).toBe(2)
    expect(JSON.stringify(attributes)).not.toContain(secret)
    expect(JSON.stringify(attributes)).not.toContain('private input')
  })

  it('should sanitize event resources and mapped tool attributes', () => {
    const event = createTelemetryEvent({
      traceId: 'trace-1',
      kind: 'tool.execute',
      resource: { 'enduser.id': 'user@example.com' },
      attributes: mapTelemetryAttributes('tool.execute', {
        toolName: 'search',
        argsSummary: 'password=hunter2',
        resultSummary: 'secret response',
        duration: 50,
      }),
    })

    expect(event.resource['enduser.id']).toMatchObject({ redacted: true })
    expect(event.attributes['tool.args_summary']).toMatchObject({ redacted: true })
    expect(event.attributes['tool.result_summary']).toMatchObject({ redacted: true })
    expect(JSON.stringify(event)).not.toContain('hunter2')
    expect(JSON.stringify(event)).not.toContain('secret response')
  })
})

describe('TraceManager', () => {
  it('should reuse the request trace ID and create an agent child span', () => {
    const manager = new TraceManager()
    const trace = withTraceContext({
      traceId: 'a'.repeat(32),
      spanId: 'b'.repeat(16),
      traceFlags: '01',
    }, () => manager.startAgentTrace('agent-1', 'user-1', 'private input'))

    expect(trace.traceId).toBe('a'.repeat(32))
    expect(trace.rootSpanId).not.toBe('b'.repeat(16))
    expect(trace.rootSpanId).toMatch(/^span_/)
  })

  it('should create W3C-compatible identifiers without a request context', () => {
    const trace = new TraceManager().startAgentTrace('agent-1', 'user-1', 'input')

    expect(trace.traceId).toMatch(/^[0-9a-f]{32}$/)
    expect(trace.rootSpanId).toMatch(/^[0-9a-f]{16}$/)
  })
})
