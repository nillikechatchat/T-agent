// ====================================================
// MCP v2 客户端
// 支持 Streamable HTTP（MCP 2025 扩展）和 stdio 两种传输
// 与现有 mcp-client.ts 并行运作，逐步替换
// ====================================================

import { spawn, type ChildProcess } from 'child_process'
import { TIMEOUT } from '@/lib/constants'
import type {
  McpV2ClientOptions,
  McpTool,
  McpToolResult,
  McpResource,
  McpResourceContent,
  ServerCapabilities,
  JsonRpcRequest,
  JsonRpcResponse,
} from './types'

// ----------------------------------------------------
// 内部连接元数据
// ----------------------------------------------------

interface ConnectionMeta {
  process?: ChildProcess
  url?: string
  command?: string
  args?: string[]
  env?: Record<string, string>
  nextId: number
  pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>
  buffer: string
}

// ----------------------------------------------------
// SSE 行解析
// ----------------------------------------------------

type SSELineHandler = (eventType: string, data: string) => void

function parseSSELines(body: string, handler: SSELineHandler): void {
  let currentEvent = ''
  let currentData = ''
  for (const line of body.split('\n')) {
    if (line.startsWith('event: ')) {
      currentEvent = line.slice(7).trim()
    } else if (line.startsWith('data: ')) {
      currentData += line.slice(6)
    } else if (line === '' && currentData) {
      handler(currentEvent || 'message', currentData)
      currentEvent = ''
      currentData = ''
    }
  }
  // flush last
  if (currentData) {
    handler(currentEvent || 'message', currentData)
  }
}

// ----------------------------------------------------
// McpV2Client
// ----------------------------------------------------

export class McpV2Client {
  private options: McpV2ClientOptions
  private meta: ConnectionMeta
  private _connected = false
  private _tools: McpTool[] = []
  private _resources: McpResource[] = []
  private _capabilities: ServerCapabilities | null = null
  private _connectPromise: Promise<ServerCapabilities> | null = null

  constructor(options: McpV2ClientOptions) {
    this.options = {
      connectTimeout: TIMEOUT.MCP,
      requestTimeout: TIMEOUT.MCP,
      ...options,
    }
    this.meta = { nextId: 1, pending: new Map(), buffer: '' }
  }

  get connected(): boolean {
    return this._connected
  }

  get tools(): McpTool[] {
    return this._tools
  }

  get resources(): McpResource[] {
    return this._resources
  }

  get capabilities(): ServerCapabilities | null {
    return this._capabilities
  }

  // ============ 连接管理 ============

  async connect(): Promise<ServerCapabilities> {
    if (this._connected) return this._capabilities!
    if (this._connectPromise) return this._connectPromise

    this._connectPromise = (async () => {
      const { transport } = this.options
      const timeout = this.options.connectTimeout || TIMEOUT.MCP

      if (transport === 'stdio') {
        await this.connectStdio(timeout)
      } else {
        await this.connectHttp(timeout)
      }

      this._connected = true
      return this._capabilities!
    })().finally(() => {
      this._connectPromise = null
    })

    return this._connectPromise
  }

  private async connectStdio(timeout: number): Promise<void> {
    const { command, args, env } = this.options
    if (!command) throw new Error('stdio 传输需要提供 command')

    this.meta.command = command
    this.meta.args = args
    this.meta.env = env

    const proc = spawn(command, args || [], {
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    })

    this.meta.process = proc

    // stderr 日志收集
    proc.stderr?.on('data', (chunk: Buffer) => {
      // stderr 仅记录不阻塞；MCP 服务器正常数据走 stdout
    })

    // stdout 按行解析 JSON-RPC 响应
    proc.stdout?.on('data', (chunk: Buffer) => {
      this.meta.buffer += chunk.toString()
      const lines = this.meta.buffer.split('\n')
      this.meta.buffer = lines.pop() || ''
      for (const line of lines) {
        if (!line.trim()) continue
        try {
          const parsed = JSON.parse(line) as JsonRpcResponse & { method?: string }
          // 服务端发起的请求（MCP 2025-11 elicitation / sampling）
          if (parsed.method && parsed.id !== undefined && !('result' in parsed) && !('error' in parsed)) {
            void this.handleServerRequest(parsed.id, parsed.method, (parsed as { params?: Record<string, unknown> }).params)
            continue
          }
          const resp: JsonRpcResponse = parsed
          const pending = this.meta.pending.get(resp.id)
          if (pending) {
            this.meta.pending.delete(resp.id)
            if (resp.error) {
              pending.reject(new Error(resp.error.message))
            } else {
              pending.resolve(resp.result)
            }
          }
        } catch {
          // 非 JSON 行忽略
        }
      }
    })

    proc.on('error', (err) => {
      // 拒绝所有待处理请求
      for (const [, p] of this.meta.pending) {
        p.reject(err)
      }
      this.meta.pending.clear()
      this._connected = false
    })

    proc.on('exit', () => {
      this._connected = false
    })

    // 发送 initialize
    const initResult = await this.sendStdioRequest('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {}, resources: {} },
      clientInfo: { name: 't-agent', version: '1.0.0' },
    }, timeout)

    this._capabilities = initResult as ServerCapabilities

    // 发送 initialized 通知
    this.sendStdioNotification('notifications/initialized', {})

    // 获取工具列表
    const toolsResult = await this.sendStdioRequest('tools/list', {}, timeout)
    this._tools = (toolsResult as { tools: McpTool[] }).tools || []

    // 获取资源列表
    try {
      const resourcesResult = await this.sendStdioRequest('resources/list', {}, timeout)
      this._resources = (resourcesResult as { resources: McpResource[] }).resources || []
    } catch {
      this._resources = []
    }
  }

  // 处理服务端发起的 JSON-RPC 请求（MCP 2025-11 elicitation / sampling）
  private async handleServerRequest(
    id: number | string,
    method: string,
    params?: Record<string, unknown>,
  ): Promise<void> {
    let response: {
      jsonrpc: '2.0'
      id: number | string
      result?: unknown
      error?: { code: number; message: string }
    }
    const handler = this.options.onServerRequest
    if (!handler) {
      response = { jsonrpc: '2.0', id, error: { code: -32601, message: `Unsupported server request: ${method}` } }
    } else {
      try {
        const outcome = await handler({ id, method, params })
        if (outcome && 'error' in outcome) {
          response = { jsonrpc: '2.0', id, error: { code: -32601, message: outcome.error } }
        } else if (outcome && 'result' in outcome) {
          response = { jsonrpc: '2.0', id, result: outcome.result }
        } else {
          response = { jsonrpc: '2.0', id, error: { code: -32601, message: `Declined: ${method}` } }
        }
      } catch (error) {
        response = { jsonrpc: '2.0', id, error: { code: -32603, message: (error as Error).message } }
      }
    }
    try {
      this.meta.process?.stdin?.write(JSON.stringify(response) + '\n')
    } catch {
      // 写入失败忽略（连接可能已关闭）
    }
  }

  private async connectHttp(timeout: number): Promise<void> {
    const { url } = this.options
    if (!url) throw new Error('streamable-http/sse 传输需要提供 url')

    this.meta.url = url

    // 发送 initialize
    const initResult = await this.sendHttpRequest('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: { tools: {}, resources: {} },
      clientInfo: { name: 't-agent', version: '1.0.0' },
    }, timeout)

    this._capabilities = initResult as ServerCapabilities

    // 发送 initialized 通知
    await this.sendHttpNotification('notifications/initialized', {})

    // 获取工具列表
    const toolsResult = await this.sendHttpRequest('tools/list', {}, timeout)
    this._tools = (toolsResult as { tools: McpTool[] }).tools || []

    // 获取资源列表
    try {
      const resourcesResult = await this.sendHttpRequest('resources/list', {}, timeout)
      this._resources = (resourcesResult as { resources: McpResource[] }).resources || []
    } catch {
      this._resources = []
    }
  }

  async disconnect(): Promise<void> {
    this._connected = false
    if (this.meta.process) {
      try { this.meta.process.kill() } catch { /* ignore */ }
      this.meta.process = undefined
    }
    for (const [, p] of this.meta.pending) {
      p.reject(new Error('Connection closed'))
    }
    this.meta.pending.clear()
  }

  // ============ 工具操作 ============

  async listTools(): Promise<McpTool[]> {
    if (!this._connected) await this.connect()
    const result = await this.sendRequest('tools/list', {})
    const list = (result as { tools: McpTool[] }).tools || []
    this._tools = list
    return list
  }

  async *callTool(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): AsyncGenerator<McpToolResult> {
    if (!this._connected) await this.connect()

    const isHttp = this.options.transport !== 'stdio'

    if (isHttp && this.meta.url) {
      // Streamable HTTP: POST /message，接收 SSE 流式响应
      yield* this.callToolStreamHttp(name, args, signal)
    } else {
      // stdio: 单次调用
      const result = await this.sendStdioRequest('tools/call', {
        name,
        arguments: args,
      }, this.options.requestTimeout)
      const r = result as { content: McpToolResult['content']; isError?: boolean }
      yield { content: r.content || [], isError: r.isError }
    }
  }

  private async *callToolStreamHttp(
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ): AsyncGenerator<McpToolResult> {
    const url = this.meta.url!
    const controller = new AbortController()
    const onAbort = () => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', onAbort, { once: true })
    }
    const timeoutMs = this.options.requestTimeout || TIMEOUT.MCP
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const resp = await fetch(`${url}/message`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify(this.makeRequest('tools/call', { name, arguments: args })),
        signal: controller.signal,
      })

      if (!resp.ok) {
        throw new Error(`MCP HTTP ${resp.status}: ${resp.statusText}`)
      }

      const contentType = resp.headers.get('content-type') || ''

      if (contentType.includes('text/event-stream')) {
        const emitSseData = (data: string): McpToolResult => {
          try {
            const parsed = JSON.parse(data)
            const respData = parsed as JsonRpcResponse
            if (respData.result) {
              const r = respData.result as { content: McpToolResult['content']; isError?: boolean }
              return { content: r.content || [], isError: r.isError }
            } else if (respData.error) {
              return { content: [{ type: 'text', text: `Error: ${respData.error.message}` }], isError: true }
            }
          } catch {
            return { content: [{ type: 'text', text: data }] }
          }
          return { content: [{ type: 'text', text: data }] }
        }

        if (resp.body && typeof resp.body.getReader === 'function') {
          // 增量流式读取 SSE，避免缓冲整个响应体
          const reader = resp.body.getReader()
          const decoder = new TextDecoder()
          let buffer = ''
          let currentData = ''
          try {
            while (true) {
              const { done, value } = await reader.read()
              if (done) break
              buffer += decoder.decode(value, { stream: true })
              const lines = buffer.split(/\r?\n/)
              buffer = lines.pop() ?? ''
              for (const line of lines) {
                if (line.startsWith('data: ')) {
                  currentData += (currentData ? '\n' : '') + line.slice(6)
                } else if (line === '' && currentData) {
                  yield emitSseData(currentData)
                  currentData = ''
                }
              }
            }
            buffer += decoder.decode()
            if (buffer.startsWith('data: ')) {
              currentData += (currentData ? '\n' : '') + buffer.slice(6)
            }
            if (currentData) {
              yield emitSseData(currentData)
            }
          } finally {
            reader.releaseLock()
          }
        } else {
          const text = await resp.text()
          const chunks: Array<{ event: string; data: string }> = []
          parseSSELines(text, (event, data) => {
            chunks.push({ event, data })
          })
          for (const chunk of chunks) {
            yield emitSseData(chunk.data)
          }
        }
      } else {
        // JSON 同步响应
        const result = await resp.json() as unknown
        const r = (result as { result?: { content: McpToolResult['content']; isError?: boolean } })?.result
        yield { content: r?.content || [], isError: r?.isError }
      }
    } finally {
      clearTimeout(timeoutId)
      if (signal) {
        signal.removeEventListener('abort', onAbort)
      }
    }
  }

  // ============ 资源操作 ============

  async listResources(): Promise<McpResource[]> {
    if (!this._connected) await this.connect()
    try {
      const result = await this.sendRequest('resources/list', {})
      const list = (result as { resources: McpResource[] }).resources || []
      this._resources = list
      return list
    } catch {
      return this._resources
    }
  }

  async readResource(uri: string): Promise<McpResourceContent> {
    if (!this._connected) await this.connect()
    const result = await this.sendRequest('resources/read', { uri })
    return (result as { contents: McpResourceContent[] }).contents?.[0] || { uri, text: '' }
  }

  // ============ JSON-RPC 底层通信 ============

  private sendRequest(method: string, params: unknown, timeoutMs?: number): Promise<unknown> {
    if (this.options.transport === 'stdio') {
      return this.sendStdioRequest(method, params, timeoutMs)
    }
    return this.sendHttpRequest(method, params, timeoutMs)
  }

  private makeRequest(method: string, params: unknown): JsonRpcRequest {
    const id = this.meta.nextId++
    return { jsonrpc: '2.0', id, method, params }
  }

  private async sendStdioRequest(
    method: string,
    params: unknown,
    timeoutMs?: number,
  ): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const req = this.makeRequest(method, params)
      const t = timeoutMs || TIMEOUT.MCP

      const timer = setTimeout(() => {
        this.meta.pending.delete(req.id)
        reject(new Error(`MCP request timeout: ${method}`))
      }, t)

      this.meta.pending.set(req.id, {
        resolve: (v) => { clearTimeout(timer); resolve(v) },
        reject: (e) => { clearTimeout(timer); reject(e) },
      })

      try {
        this.meta.process?.stdin?.write(JSON.stringify(req) + '\n')
      } catch (e) {
        this.meta.pending.delete(req.id)
        clearTimeout(timer)
        reject(e)
      }
    })
  }

  private sendStdioNotification(method: string, params: unknown): void {
    const notif = { jsonrpc: '2.0' as const, method, params }
    try {
      this.meta.process?.stdin?.write(JSON.stringify(notif) + '\n')
    } catch { /* ignore */ }
  }

  private async sendHttpRequest(
    method: string,
    params: unknown,
    timeoutMs?: number,
  ): Promise<unknown> {
    const url = this.meta.url!
    const req = this.makeRequest(method, params)
    const t = timeoutMs || TIMEOUT.MCP
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), t)

    try {
      const resp = await fetch(`${url}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
        signal: controller.signal,
      })

      if (!resp.ok) {
        throw new Error(`MCP HTTP ${resp.status}: ${resp.statusText}`)
      }

      const data = await resp.json() as Record<string, unknown>

      // 兼容 JSON-RPC 响应和 REST 直接返回
      if ('result' in data && data.jsonrpc === '2.0') {
        return (data as unknown as JsonRpcResponse).result
      }
      return data
    } finally {
      clearTimeout(timer)
    }
  }

  private async sendHttpNotification(method: string, params: unknown): Promise<void> {
    const url = this.meta.url!
    const notif = { jsonrpc: '2.0' as const, method, params }
    try {
      await fetch(`${url}/${method}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(notif),
        signal: AbortSignal.timeout(this.options.requestTimeout || TIMEOUT.MCP),
      })
    } catch { /* ignore */ }
  }
}
