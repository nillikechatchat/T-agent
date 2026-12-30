import { afterEach, describe, expect, it, vi } from 'vitest'

import { McpEmailClient, McpEmailToolError } from '@/lib/mcp-email-client'

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  })
}

describe('mcp email client', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('initializes with a session, calls a tool and closes with DELETE', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse(
        { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } },
        { 'mcp-session-id': 'sess-1' }
      ))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(jsonResponse({
        jsonrpc: '2.0',
        id: 2,
        result: { content: [{ type: 'text', text: '{"messages":[]}' }] },
      }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    const client = new McpEmailClient({ url: 'https://mcp.example.com/mcp', token: 'mcp-token' })
    const text = await client.callTool('list_messages', {})
    await client.close()

    expect(text).toBe('{"messages":[]}')
    expect(fetchMock).toHaveBeenCalledTimes(4)
    const [initUrl, initRequest] = fetchMock.mock.calls[0]
    expect(initUrl).toBe('https://mcp.example.com/mcp')
    expect(initRequest.method).toBe('POST')
    expect(initRequest.headers.authorization).toBe('Bearer mcp-token')
    expect(JSON.parse(initRequest.body).method).toBe('initialize')

    const notifyRequest = JSON.parse(fetchMock.mock.calls[1][1].body)
    expect(notifyRequest).toEqual({ jsonrpc: '2.0', method: 'notifications/initialized' })

    const toolRequest = JSON.parse(fetchMock.mock.calls[2][1].body)
    expect(toolRequest.method).toBe('tools/call')
    expect(toolRequest.params).toEqual({ name: 'list_messages', arguments: {} })
    expect(fetchMock.mock.calls[2][1].headers['mcp-session-id']).toBe('sess-1')

    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE')
    expect(fetchMock.mock.calls[3][1].headers['mcp-session-id']).toBe('sess-1')
  })

  it('parses SSE-encoded tool responses', async () => {
    const toolPayload = {
      jsonrpc: '2.0',
      id: 2,
      result: {
        content: [{ type: 'text', text: '{"messages":[{"id":"m1"}]}' }],
      },
    }
    const sse = `event: message\ndata: ${JSON.stringify(toolPayload)}\n\n`
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(sse, {
        status: 200,
        headers: { 'content-type': 'text/event-stream' },
      }))
    vi.stubGlobal('fetch', fetchMock)

    const client = new McpEmailClient({ url: 'https://mcp.example.com/mcp' })
    const text = await client.callTool('list_messages', {})

    expect(text).toContain('"messages"')
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBeUndefined()
  })

  it('throws when the tool reports isError', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(jsonResponse({
        jsonrpc: '2.0',
        id: 2,
        result: { isError: true, content: [] },
      }))
    vi.stubGlobal('fetch', fetchMock)

    const client = new McpEmailClient({ url: 'https://mcp.example.com/mcp' })
    const failure = await client.callTool('list_messages', {}).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(McpEmailToolError)
    expect((failure as Error).message).toContain('list_messages')
  })

  it('throws when the tool returns no text content', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ jsonrpc: '2.0', id: 1, result: {} }))
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(jsonResponse({
        jsonrpc: '2.0',
        id: 2,
        result: { content: [{ type: 'image', data: 'abc' }] },
      }))
    vi.stubGlobal('fetch', fetchMock)

    const client = new McpEmailClient({ url: 'https://mcp.example.com/mcp' })
    await expect(client.callTool('list_messages', {})).rejects.toThrow('未返回文本内容')
  })

  it('surfaces HTTP failures and JSON-RPC errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 503 })))
    const failingClient = new McpEmailClient({ url: 'https://mcp.example.com/mcp' })
    await expect(failingClient.callTool('list_messages', {})).rejects.toThrow('MCP 服务器返回 503')

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({
        jsonrpc: '2.0',
        id: 1,
        error: { code: -32601, message: 'initialize not supported' },
      }))
    vi.stubGlobal('fetch', fetchMock)
    const rpcClient = new McpEmailClient({ url: 'https://mcp.example.com/mcp' })
    await expect(rpcClient.callTool('list_messages', {})).rejects.toThrow('initialize not supported')
  })
})
