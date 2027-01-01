import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'

describe('CodebaseRetriever 跨平台异步检索', () => {
  let tempRoot = ''

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'tagent-codebase-'))
    await mkdir(join(tempRoot, 'src', 'lib'), { recursive: true })
    await mkdir(join(tempRoot, 'src', 'node_modules', 'pkg'), { recursive: true })
    await writeFile(
      join(tempRoot, 'src', 'lib', 'sample.ts'),
      'export function computeSmartRoute() {\n  return "ok"\n}\n',
      'utf-8'
    )
    await writeFile(
      join(tempRoot, 'src', 'node_modules', 'pkg', 'ignored.ts'),
      'export function computeSmartRoute() { return "ignored" }\n',
      'utf-8'
    )
  })

  afterEach(async () => {
    if (tempRoot) {
      await rm(tempRoot, { recursive: true, force: true })
    }
  })

  it('在跨平台目录中异步检索并跳过 node_modules', async () => {
    const { CodebaseRetriever } = await import('@/lib/rag/retrievers')
    const retriever = new CodebaseRetriever(tempRoot)
    const results = await retriever.search('agent-1', 'computeSmartRoute', 5)
    expect(results).toHaveLength(1)
    expect(results[0].citation).toBe('#code:src/lib/sample.ts:1')
    expect(results[0].content).toContain('computeSmartRoute')
  })
})

describe('Observability 与 Telemetry 稳定性', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('queryTraces 应容错损坏的 spans JSON 而不抛异常', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.observabilityTrace.findMany).mockResolvedValueOnce([
      { id: 't1', traceId: 'tr1', agentId: 'a1', spans: '{invalid-json' },
    ] as never)

    const { queryTraces } = await import('@/lib/observability')
    const res = await queryTraces({ agentId: 'a1' })
    expect(res.traces).toHaveLength(1)
  })

  it('getAggregatedMetrics 使用聚合字段并返回正确统计', async () => {
    const { db } = await import('@/lib/db')
    vi.mocked(db.observabilityTrace.findMany).mockResolvedValueOnce([
      { agentId: 'a1', totalTokens: 100, totalCost: 0.01, duration: 200, status: 'completed' },
      { agentId: 'a1', totalTokens: 50, totalCost: 0.005, duration: 100, status: 'failed' },
    ] as never)

    const { getAggregatedMetrics } = await import('@/lib/observability')
    const metrics = await getAggregatedMetrics({ agentId: 'a1' })
    expect(metrics.totalTraces).toBe(2)
    expect(metrics.totalTokens).toBe(150)
    expect(metrics.totalCost).toBeCloseTo(0.015)
    expect(metrics.avgDuration).toBe(150)
    expect(metrics.successRate).toBe(50)
  })
})

describe('Auth CSRF 与 RateLimit 容量控制', () => {
  it('CSRF token 达到容量上限时仅淘汰最旧条目而非清空所有有效 token', async () => {
    const { generateCSRFToken, validateCSRFToken, consumeCSRFToken } = await import('@/lib/auth')
    const recentTokens: string[] = []
    for (let i = 0; i < 1005; i++) {
      recentTokens.push(generateCSRFToken())
    }
    const latest = recentTokens[recentTokens.length - 1]
    expect(validateCSRFToken(latest)).toBe(true)
    consumeCSRFToken(latest)
    expect(validateCSRFToken(latest)).toBe(false)
  })

  it('rateLimit 在窗口内超限返回 429', async () => {
    const { rateLimit } = await import('@/lib/rate-limit')
    const key = `test-rl-${Date.now()}`
    expect(await rateLimit(key, { max: 2, windowMs: 60_000 })).toBeNull()
    expect(await rateLimit(key, { max: 2, windowMs: 60_000 })).toBeNull()
    const limited = await rateLimit(key, { max: 2, windowMs: 60_000 })
    expect(limited).not.toBeNull()
    expect(limited?.status).toBe(429)
  })
})

describe('MCP v2 增量流式响应与 A2A TaskManager', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('McpV2Client 支持增量 ReadableStream SSE 解析', async () => {
    const { McpV2Client } = await import('@/lib/mcp-v2/client')
    const client = new McpV2Client({ transport: 'streamable-http', url: 'https://mcp.example.test' })
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"jsonrpc":"2.0","id":1,"result":{"content":[{"type":"text","text":"part1"}]}}\n'))
        controller.enqueue(encoder.encode('\ndata: {"jsonrpc":"2.0","id":2,"result":{"content":[{"type":"text","text":"part2"}]}}\n\n'))
        controller.close()
      },
    })

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ jsonrpc: '2.0', id: 1, result: { capabilities: {} } }), { status: 200 }))
      .mockResolvedValueOnce(new Response('', { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { tools: [] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ jsonrpc: '2.0', id: 3, result: { resources: [] } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } }))

    vi.stubGlobal('fetch', fetchMock)

    const outputs: string[] = []
    for await (const chunk of client.callTool('echo', { text: 'hi' })) {
      outputs.push(chunk.content.map((c) => c.text).join(''))
    }
    expect(outputs).toEqual(['part1', 'part2'])
  })

  it('A2A TaskManager 支持状态流转并拒绝取消 working 任务', async () => {
    const { getTaskManager } = await import('@/lib/a2a/task-manager')
    const tm = getTaskManager()
    const taskId = tm.createTask({
      message: { messageId: 'm1', role: 'user', parts: [{ type: 'text', text: 'hello' }] },
    })
    tm.updateTaskState(taskId, 'working')
    expect(tm.cancelTask(taskId)).toBe(false)
    tm.updateTaskState(taskId, 'completed', {
      messageId: 'm2',
      role: 'agent',
      parts: [{ type: 'text', text: 'done' }],
    })
    expect(tm.getTaskStatus(taskId)?.state).toBe('completed')
  })
})
