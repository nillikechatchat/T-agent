import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  classifyLlmError,
  computeRetryDelayMs,
  parseRetryAfterMs,
} from '@/lib/llm-retry'

const resolveSmartRouteCandidates = vi.fn()

vi.mock('@/lib/protocol-stack/route-engine', () => ({
  resolveSmartRouteCandidates,
  inferTaskTypeFromMessages: () => 'general',
}))
vi.mock('@/lib/protocol-stack/gateway-policy', () => ({
  checkGatewayRequest: vi.fn(async () => ({ allowed: true })),
  acquireGatewaySlot: vi.fn(() => () => {}),
  recordCircuitFailure: vi.fn(),
  recordCircuitSuccess: vi.fn(),
}))
vi.mock('@/lib/metrics', () => ({ recordLlmCall: vi.fn() }))
vi.mock('@/lib/models', () => ({ calculateCost: () => 0 }))
vi.mock('@/lib/provider-config-cache', () => ({
  getDecryptedProviderApiKey: () => 'test-key',
}))
vi.mock('@/lib/db', () => ({
  db: {
    modelCallLog: { create: vi.fn(async () => ({})) },
    setting: { findUnique: vi.fn(async () => null) },
    customProvider: { findUnique: vi.fn(async () => null), findMany: vi.fn(async () => []) },
  },
}))

function candidate(providerId: string, modelId = 'model-a') {
  return {
    routeId: providerId,
    providerId,
    providerName: providerId,
    baseUrl: `https://${providerId}.example.com/v1`,
    apiKey: 'sk-test',
    modelId,
    taskType: 'general',
    score: 90,
    healthy: true,
    reason: 'smart',
    inputPricePerMillion: 0,
    outputPricePerMillion: 0,
  }
}

function sseResponse(frames: string[]): Response {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(encoder.encode(frame))
      controller.close()
    },
  })
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
}

async function collect<T>(generator: AsyncGenerator<T>): Promise<T[]> {
  const items: T[] = []
  for await (const item of generator) items.push(item)
  return items
}

describe('llm retry helpers', () => {
  afterEach(() => {
    delete process.env.LLM_RETRY_BASE_DELAY_MS
  })

  it('classifies retryable transport errors and non-retryable auth errors', () => {
    expect(classifyLlmError({ status: 429, message: 'Too Many Requests' })).toMatchObject({
      category: 'rate_limit',
      retryable: true,
    })
    expect(classifyLlmError(new Error('401 unauthorized invalid api key'))).toMatchObject({
      category: 'authentication',
      retryable: false,
    })
    expect(classifyLlmError(new Error('fetch failed: ECONNRESET'))).toMatchObject({
      category: 'network',
      retryable: true,
    })
    expect(classifyLlmError(Object.assign(new Error('boom'), { status: 503 }))).toMatchObject({
      category: 'upstream_5xx',
      retryable: true,
    })
    expect(classifyLlmError(new Error('调用失败 (402): 余额不足'))).toMatchObject({
      category: 'billing',
      retryable: false,
    })
  })

  it('parses Retry-After seconds and HTTP dates and caps backoff', () => {
    expect(parseRetryAfterMs('2', 1000)).toBe(2000)
    const now = Date.parse('2026-01-01T00:00:00.000Z')
    expect(parseRetryAfterMs('Thu, 01 Jan 2026 00:00:05 GMT', now)).toBe(5000)
    expect(
      computeRetryDelayMs(3, undefined, { baseDelayMs: 100, maxDelayMs: 300 })
    ).toBe(300)
    expect(
      computeRetryDelayMs(1, 60_000, { baseDelayMs: 100, maxDelayMs: 5_000 })
    ).toBe(5_000)
  })

  it('fails over to the next smart-route candidate on 429 and surfaces retry events', async () => {
    resolveSmartRouteCandidates.mockResolvedValue({
      candidates: [candidate('provider-a'), candidate('provider-b')],
    })
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('rate limited', { status: 429, headers: { 'Retry-After': '1' } }))
      .mockResolvedValueOnce(
        sseResponse([
          'data: {"choices":[{"delta":{"content":"你好"}}]}\n\n',
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\n\n',
          'data: [DONE]\n\n',
        ])
      )
    vi.stubGlobal('fetch', fetchMock)

    const { streamChatCompletion } = await import('@/lib/llm')
    const chunks = await collect(
      streamChatCompletion([{ role: 'user', content: 'hi' }], {
        model: 'custom:provider-a:model-a',
      })
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(chunks.some((chunk) => chunk.type === 'retry' && chunk.reason === 'rate_limit')).toBe(true)
    expect(chunks.filter((chunk) => chunk.type === 'token').map((chunk) => chunk.content).join('')).toBe('你好')
    expect(chunks.at(-1)).toMatchObject({ type: 'done', usage: { totalTokens: 5 } })
    vi.unstubAllGlobals()
  })

  it('retries the same candidate on transient 5xx before succeeding', async () => {
    process.env.LLM_RETRY_BASE_DELAY_MS = '1'
    resolveSmartRouteCandidates.mockResolvedValue({
      candidates: [candidate('provider-a')],
    })
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('upstream error', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ok' } }],
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
    vi.stubGlobal('fetch', fetchMock)

    const { chatCompletion } = await import('@/lib/llm')
    const result = await chatCompletion([{ role: 'user', content: 'hi' }], {
      model: 'custom:provider-a:model-a',
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.content).toBe('ok')
    vi.unstubAllGlobals()
  })

  it('does not switch candidates after tokens were emitted', async () => {
    resolveSmartRouteCandidates.mockResolvedValue({
      candidates: [candidate('provider-a'), candidate('provider-b')],
    })
    const encoder = new TextEncoder()
    let streamController: ReadableStreamDefaultController<Uint8Array> | null = null
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        streamController = controller
        controller.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"部分内容已经输出完成，接下来还需要继续生成更多内容"}}]}\n\n'))
      },
    })
    const fetchMock = vi.fn().mockResolvedValueOnce(new Response(body, { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)

    const { streamChatCompletion } = await import('@/lib/llm')
    const generator = streamChatCompletion([{ role: 'user', content: 'hi' }], {
      model: 'custom:provider-a:model-a',
    })
    const first = await generator.next()
    expect(first.value).toMatchObject({ type: 'token' })
    // 第一段 token 已发出后连接中断：应直接失败，不能切换候选重复输出
    streamController!.error(new Error('connection reset'))
    await expect(generator.next()).rejects.toThrow()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})
