// Personal Agent：MCP 邮件同步用的自包含 JSON-RPC 客户端。
// 只依赖全局 fetch，连接器侧可以独立测试；stdio 服务器不走这里（同步进程保持无子进程）。

export interface McpEmailToolResult {
  text: string
}

export class McpEmailToolError extends Error {}

/**
 * Streamable HTTP 传输的单连接器客户端： initialize → tools/call → close。
 * 响应支持 application/json 与 SSE 两种编码；收到同 id 的响应即完成。
 */
export class McpEmailClient {
  private readonly url: string
  private readonly headers: Record<string, string>
  private readonly timeoutMs: number
  private sessionId: string | null
  private nextId = 1
  private initialized = false
  private closed = false

  constructor(options: {
    url: string
    token?: string
    sessionId?: string | null
    timeoutMs?: number
  }) {
    this.url = options.url
    this.timeoutMs = options.timeoutMs && options.timeoutMs > 0 ? options.timeoutMs : 15_000
    this.sessionId = options.sessionId || null
    this.headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
      ...(this.sessionId ? { 'mcp-session-id': this.sessionId } : {}),
    }
  }

  /** 连接并完成 MCP initialize 握手，返回会话 id（若有）。 */
  async initialize(): Promise<string | null> {
    if (this.closed) throw new McpEmailToolError('MCP 客户端已关闭')
    if (!this.initialized) {
      await this.request('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'tagent-personal-connectors', version: '1.0.0' },
      })
      const notifyResponse = await this.post({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      })
      await notifyResponse.body?.cancel().catch(() => {})
      this.initialized = true
    }
    return this.sessionId
  }

  /** 调用一个工具，把所有 text 内容拼接成一个字符串返回。 */
  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    await this.initialize()
    if (this.closed) throw new McpEmailToolError('MCP 客户端已关闭')
    const result = await this.request('tools/call', { name, arguments: args })
    const record = (result && typeof result === 'object' ? result : {}) as Record<string, unknown>
    if (record.isError === true) {
      throw new McpEmailToolError(`MCP 工具 ${name} 返回错误`)
    }
    const contents = Array.isArray(record.content) ? record.content : []
    const parts: string[] = []
    let total = 0
    for (const item of contents) {
      if (!item || typeof item !== 'object') continue
      const entry = item as Record<string, unknown>
      if (entry.type !== 'text' || typeof entry.text !== 'string') continue
      parts.push(entry.text)
      total += entry.text.length
      if (total > 2_000_000) break
    }
    if (parts.length === 0) throw new McpEmailToolError(`MCP 工具 ${name} 未返回文本内容`)
    return parts.join('\n')
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    if (!this.sessionId) return
    try {
      await fetch(this.url, {
        method: 'DELETE',
        headers: this.headers,
        redirect: 'error',
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch {
      // 关闭失败不影响同步结果
    }
  }

  private async request(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = this.nextId++
    const payload = {
      jsonrpc: '2.0',
      id,
      method,
      params,
    } as Record<string, unknown>
    const response = await this.post(payload)
    const body = await this.readResponseBody(response)
    const message = findResponseMessage(body, id)
    if (message === undefined) {
      throw new McpEmailToolError(`MCP 响应缺少 id=${id} 的结果`)
    }
    if (message.error && typeof message.error === 'object') {
      const error = message.error as { code?: unknown; message?: unknown }
      throw new McpEmailToolError(
        `MCP ${method} 失败: ${typeof error.message === 'string' ? error.message : `code ${String(error.code ?? 'unknown')}`}`
      )
    }
    return message.result
  }

  private async post(body: Record<string, unknown>, timeoutMs = this.timeoutMs): Promise<Response> {
    let response: Response
    try {
      response = await fetch(this.url, {
        method: 'POST',
        headers: this.headers,
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      throw new McpEmailToolError(`MCP 服务器请求失败: ${(error as Error).message.slice(0, 300)}`)
    }
    if (!response.ok) {
      throw new McpEmailToolError(`MCP 服务器返回 ${response.status}`)
    }
    const sessionHeader = response.headers.get('mcp-session-id')
    if (sessionHeader && !this.sessionId) {
      this.sessionId = sessionHeader
      this.headers['mcp-session-id'] = sessionHeader
    }
    return response
  }

  private async readResponseBody(response: Response): Promise<unknown[]> {
    const contentType = (response.headers.get('content-type') || '').toLowerCase()
    const text = await response.text()
    if (text.length > 2_000_000) throw new McpEmailToolError('MCP 响应过大')
    if (!text.trim()) return []
    if (contentType.includes('text/event-stream')) {
      return parseSseMessages(text)
    }
    try {
      return [JSON.parse(text)]
    } catch {
      throw new McpEmailToolError('MCP 响应不是合法 JSON')
    }
  }
}

function parseSseMessages(text: string): unknown[] {
  const messages: unknown[] = []
  for (const block of text.split(/\r?\n\r?\n/)) {
    const dataLines = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).trim())
      .filter((line) => line.length > 0)
    if (dataLines.length === 0) continue
    try {
      messages.push(JSON.parse(dataLines.join('\n')))
    } catch {
      // 忽略无法解析的 SSE 数据块
    }
  }
  return messages
}

function findResponseMessage(messages: unknown[], id: number): Record<string, unknown> | undefined {
  for (const item of messages) {
    if (!item || typeof item !== 'object') continue
    const record = item as Record<string, unknown>
    if ((record.id === id || record.id === String(id)) && ('result' in record || 'error' in record)) {
      return record
    }
  }
  return undefined
}
