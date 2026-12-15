// ====================================================
// MCP 客户端管理器
// 管理 MCP（Model Context Protocol）服务器连接与工具调用
// 支持三种传输方式：stdio（子进程）/ http / sse
// 不依赖外部 MCP SDK，使用原生 fetch + child_process 实现简化版
// JSON-RPC 2.0 over stdio（行分隔）/ http（POST 请求）
// ====================================================

import { spawn, type ChildProcess } from 'child_process'
import { db } from '@/lib/db'
import { TIMEOUT } from '@/lib/constants'
import { createProtocolSpan, scheduleTelemetryExport } from '@/lib/telemetry-exporter'
import { getTraceContext, createTraceContext, injectTraceHeaders } from '@/lib/trace-context'

// ----------------------------------------------------
// 类型定义
// ----------------------------------------------------

/** MCP 传输方式 */
export type McpTransport = 'stdio' | 'http' | 'sse'

/** MCP 工具描述 */
export interface McpTool {
  name: string
  description: string
  inputSchema: unknown
}

/** MCP 连接状态 */
export type McpConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error'

/** MCP 连接信息（可序列化，用于状态展示与 DB 同步） */
export interface McpConnection {
  id: string
  name: string
  transport: McpTransport
  status: McpConnectionStatus
  tools: McpTool[]
  lastError: string
}

// ----------------------------------------------------
// JSON-RPC 2.0 协议类型
// ----------------------------------------------------

interface JsonRpcRequest {
  jsonrpc: '2.0'
  id: number
  method: string
  params?: unknown
}

interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: number
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

// ----------------------------------------------------
// 内部连接元数据（运行时不可序列化数据）
// ----------------------------------------------------

interface ConnectionMeta {
  /** stdio 模式的子进程 */
  process?: ChildProcess
  /** http/sse 模式的服务器 URL */
  url?: string
  /** stdio 模式的命令 */
  command?: string
  /** stdio 模式的参数 */
  args?: string[]
  /** stdio 模式的环境变量 */
  env?: Record<string, string>
  /** JSON-RPC 自增请求 ID */
  nextId: number
  /** 待处理的请求：id -> resolver */
  pending: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>
  /** stdout 行缓冲区（stdio 模式按行解析 JSON-RPC 响应） */
  buffer: string
}

// ----------------------------------------------------
// MCP 客户端管理器（单例）
// ----------------------------------------------------

class McpClientManager {
  /** 连接信息表：id -> McpConnection */
  private connections: Map<string, McpConnection> = new Map()
  /** 运行时元数据表：id -> ConnectionMeta */
  private metas: Map<string, ConnectionMeta> = new Map()

  // --------------------------------------------------
  // stdio 连接：通过子进程 stdin/stdout 进行 JSON-RPC 通信
  // --------------------------------------------------

  /**
   * 启动子进程并建立 stdio MCP 连接
   * 流程：spawn -> initialize -> tools/list -> 标记 connected
   */
  async connectStdio(
    id: string,
    name: string,
    command: string,
    args: string[],
    env?: Record<string, string>,
  ): Promise<boolean> {
    // 若已存在同名连接，先断开
    await this.disconnect(id)

    const conn: McpConnection = {
      id,
      name,
      transport: 'stdio',
      status: 'connecting',
      tools: [],
      lastError: '',
    }
    const meta: ConnectionMeta = {
      command,
      args,
      env,
      nextId: 1,
      pending: new Map(),
      buffer: '',
    }

    this.connections.set(id, conn)
    this.metas.set(id, meta)

    try {
      const child = spawn(command, args, {
        env: { ...process.env, ...(env ?? {}) },
        stdio: ['pipe', 'pipe', 'pipe'],
      })
      meta.process = child

      // 子进程 stdout：按行解析 JSON-RPC 响应
      child.stdout?.on('data', (chunk: Buffer) => {
        this.handleStdoutData(id, chunk)
      })

      // 子进程 stderr：记录错误日志
      child.stderr?.on('data', (chunk: Buffer) => {
        const msg = chunk.toString().trim()
        if (msg) {
          console.warn(`[MCP stdio:${name}] stderr:`, msg)
        }
      })

      // 子进程退出：标记连接错误
      child.on('error', (err) => {
        console.error(`[MCP stdio:${name}] 进程错误:`, err)
        this.markError(id, `进程错误: ${err.message}`)
      })

      child.on('exit', (code, signal) => {
        console.warn(`[MCP stdio:${name}] 进程退出 code=${code} signal=${signal}`)
        const c = this.connections.get(id)
        if (c && c.status !== 'error') {
          c.status = 'disconnected'
        }
        // 拒绝所有待处理请求
        this.rejectAllPending(id, new Error(`子进程退出 code=${code}`))
      })

      // 1. 发送 initialize 请求
      const initResult = await this.sendStdioRequest(id, 'initialize', {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'T-agent', version: '1.0.0' },
      })
      // 发送 initialized 通知（无 id）
      this.sendStdioNotification(id, 'notifications/initialized', {})

      // 2. 获取工具列表
      const toolsResult = await this.sendStdioRequest(id, 'tools/list', undefined)
      const tools = this.parseToolsResult(toolsResult)
      conn.tools = tools
      conn.status = 'connected'
      conn.lastError = ''

      return true
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.markError(id, `stdio 连接失败: ${msg}`)
      return false
    }
  }

  // --------------------------------------------------
  // http 连接：通过 POST 请求与 MCP 服务器通信
  // --------------------------------------------------

  /**
   * 建立 http MCP 连接
   * 流程：POST {url}/tools/list -> 解析工具列表 -> 标记 connected
   */
  async connectHttp(id: string, name: string, url: string): Promise<boolean> {
    await this.disconnect(id)

    const conn: McpConnection = {
      id,
      name,
      transport: 'http',
      status: 'connecting',
      tools: [],
      lastError: '',
    }
    const meta: ConnectionMeta = {
      url: url.replace(/\/$/, ''), // 去掉末尾斜杠
      nextId: 1,
      pending: new Map(),
      buffer: '',
    }

    this.connections.set(id, conn)
    this.metas.set(id, meta)

    try {
      const toolsResult = await this.sendHttpRequest(id, 'tools/list', undefined)
      const tools = this.parseToolsResult(toolsResult)
      conn.tools = tools
      conn.status = 'connected'
      conn.lastError = ''
      return true
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.markError(id, `http 连接失败: ${msg}`)
      return false
    }
  }

  // --------------------------------------------------
  // 断开连接
  // --------------------------------------------------

  /** 断开指定连接 */
  async disconnect(id: string): Promise<void> {
    const meta = this.metas.get(id)
    const conn = this.connections.get(id)

    // 拒绝所有待处理请求
    this.rejectAllPending(id, new Error('连接已断开'))

    if (meta?.process) {
      try {
        meta.process.kill('SIGTERM')
      } catch {
        // 忽略 kill 错误
      }
    }

    if (conn) {
      conn.status = 'disconnected'
    }

    this.metas.delete(id)
    // 保留 connections 记录以便查询历史状态，但标记为 disconnected
    if (conn) {
      conn.tools = []
    }
  }

  /** 断开所有连接 */
  async disconnectAll(): Promise<void> {
    const ids = Array.from(this.connections.keys())
    await Promise.all(ids.map((id) => this.disconnect(id)))
  }

  // --------------------------------------------------
  // 工具列表
  // --------------------------------------------------

  /** 列出所有已连接服务器的全部工具（附带服务器信息） */
  async listAllTools(): Promise<Array<McpTool & { serverId: string; serverName: string }>> {
    const result: Array<McpTool & { serverId: string; serverName: string }> = []
    for (const conn of this.connections.values()) {
      if (conn.status === 'connected') {
        for (const tool of conn.tools) {
          result.push({
            ...tool,
            serverId: conn.id,
            serverName: conn.name,
          })
        }
      }
    }
    return result
  }

  // --------------------------------------------------
  // 工具调用
  // --------------------------------------------------

  /**
   * 调用指定服务器的工具
   * @param serverId 服务器连接 ID
   * @param toolName 工具名
   * @param args 工具参数
   */
  async callTool(
    serverId: string,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<unknown> {
    const conn = this.connections.get(serverId)
    const meta = this.metas.get(serverId)

    if (!conn || !meta) {
      throw new Error(`MCP 连接不存在: ${serverId}`)
    }
    if (conn.status !== 'connected') {
      throw new Error(`MCP 服务器未连接 (当前状态: ${conn.status}): ${conn.name}`)
    }

    const params = { name: toolName, arguments: args }
    const startedAt = Date.now()
    const context = getTraceContext() ?? createTraceContext()
    const event = createProtocolSpan({
      traceId: context.traceId,
      parentSpanId: context.spanId,
      kind: 'mcp.call',
      startTime: startedAt,
      resource: { 'service.name': 't-agent' },
      attributes: { 'rpc.system': 'mcp', 'rpc.method': toolName, 'server.address': conn.name, 'server.id': serverId, 't_agent.mcp.transport': conn.transport },
    })

    try {
      let result: unknown
      if (conn.transport === 'stdio') {
        result = await this.sendStdioRequest(serverId, 'tools/call', params)
      } else {
        // http / sse 均走 http POST
        result = await this.sendHttpRequest(serverId, 'tools/call', params)
      }
      scheduleTelemetryExport([{ ...event, status: 'completed', endTime: Date.now(), attributes: { ...event.attributes, 't_agent.mcp.result': 'success', 't_agent.duration_ms': Date.now() - startedAt } }])
      return result
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      this.markError(serverId, `工具调用失败 (${toolName}): ${msg}`)
      scheduleTelemetryExport([{ ...event, status: 'failed', endTime: Date.now(), error: { category: 'mcp_error', message: msg }, attributes: { ...event.attributes, 't_agent.mcp.result': 'failed', 't_agent.duration_ms': Date.now() - startedAt } }])
      throw err
    }
  }

  // --------------------------------------------------
  // 连接查询
  // --------------------------------------------------

  /** 获取指定连接信息 */
  getConnection(id: string): McpConnection | undefined {
    return this.connections.get(id)
  }

  /** 列出所有连接信息 */
  listConnections(): McpConnection[] {
    return Array.from(this.connections.values())
  }

  // --------------------------------------------------
  // DB 同步
  // --------------------------------------------------

  /**
   * 从 DB 加载 MCP 服务器配置并自动连接 autoConnect 的服务器
   * 通常在应用启动时调用
   */
  async loadFromDb(): Promise<void> {
    let servers
    try {
      servers = await db.mcpServer.findMany()
    } catch (err) {
      console.error('[MCP] 从 DB 加载服务器配置失败:', err)
      return
    }

    const autoConnectTasks: Array<Promise<unknown>> = []
    for (const server of servers) {
      // 先用 DB 中的状态初始化连接信息（即使未自动连接也保留记录）
      const tools = this.safeParseJsonArray<McpTool>(server.tools)
      const existing = this.connections.get(server.id)
      if (existing?.status === 'connected') continue

      this.connections.set(server.id, {
        id: server.id,
        name: server.name,
        transport: server.transport as McpTransport,
        status: server.status as McpConnectionStatus,
        tools,
        lastError: server.lastError,
      })

      // 仅自动连接 enabled 且 autoConnect 的服务器
      if (!server.enabled || !server.autoConnect) continue

      if (server.transport === 'stdio') {
        const args = this.safeParseJsonArray<string>(server.args)
        const env = this.safeParseJsonObject<Record<string, string>>(server.env)
        autoConnectTasks.push(
          this.connectStdio(server.id, server.name, server.command, args, env).catch((err) => {
            console.error(`[MCP] 自动连接 ${server.name} 失败:`, err)
          })
        )
      } else if (server.transport === 'http' || server.transport === 'sse') {
        autoConnectTasks.push(
          this.connectHttp(server.id, server.name, server.url).catch((err) => {
            console.error(`[MCP] 自动连接 ${server.name} 失败:`, err)
          })
        )
      }
    }

    if (autoConnectTasks.length > 0) {
      await Promise.allSettled(autoConnectTasks)
    }
  }

  /**
   * 同步当前连接状态到 DB
   * 将内存中的连接状态、工具列表、错误信息写回 DB
   */
  async syncToDb(): Promise<void> {
    await Promise.allSettled(
      Array.from(this.connections.values()).map((conn) =>
        db.mcpServer.update({
          where: { id: conn.id },
          data: {
            status: conn.status,
            lastError: conn.lastError,
            tools: JSON.stringify(conn.tools),
          },
        }).catch((err) => {
          console.warn(`[MCP] 同步 ${conn.name} 状态到 DB 失败:`, err)
        })
      )
    )
  }

  // ==================================================
  // 内部辅助方法
  // ==================================================

  // --------------------------------------------------
  // stdio 通信
  // --------------------------------------------------

  /** 处理子进程 stdout 数据：按行解析 JSON-RPC 响应 */
  private handleStdoutData(id: string, chunk: Buffer): void {
    const meta = this.metas.get(id)
    if (!meta) return

    meta.buffer += chunk.toString()
    // 按换行符分割，最后一行可能不完整，保留在 buffer
    const lines = meta.buffer.split('\n')
    meta.buffer = lines.pop() ?? ''

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue
      try {
        const msg = JSON.parse(trimmed) as JsonRpcResponse
        this.handleJsonRpcResponse(id, msg)
      } catch {
        // 非 JSON 行（如日志输出），忽略
      }
    }
  }

  /** 处理单个 JSON-RPC 响应，匹配 pending 请求 */
  private handleJsonRpcResponse(id: string, msg: JsonRpcResponse): void {
    const meta = this.metas.get(id)
    if (!meta) return

    const pending = meta.pending.get(msg.id)
    if (!pending) return

    meta.pending.delete(msg.id)
    if (msg.error) {
      pending.reject(new Error(msg.error.message))
    } else {
      pending.resolve(msg.result)
    }
  }

  /** 发送 stdio JSON-RPC 请求（带 id，等待响应） */
  private sendStdioRequest(id: string, method: string, params: unknown): Promise<unknown> {
    const meta = this.metas.get(id)
    if (!meta || !meta.process?.stdin) {
      return Promise.reject(new Error('stdio 连接未就绪'))
    }

    const rpcId = meta.nextId++
    const req: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: rpcId,
      method,
      params,
    }

    return new Promise((resolve, reject) => {
      // 超时保护（默认 TIMEOUT.MCP 毫秒）
      const timer = setTimeout(() => {
        meta.pending.delete(rpcId)
        reject(new Error(`stdio 请求超时: ${method}`))
      }, TIMEOUT.MCP)

      meta.pending.set(rpcId, {
        resolve: (v) => {
          clearTimeout(timer)
          resolve(v)
        },
        reject: (e) => {
          clearTimeout(timer)
          reject(e)
        },
      })

      const data = JSON.stringify(req) + '\n'
      meta.process!.stdin!.write(data, (err) => {
        if (err) {
          meta.pending.delete(rpcId)
          clearTimeout(timer)
          reject(new Error(`写入 stdin 失败: ${err.message}`))
        }
      })
    })
  }

  /** 发送 stdio JSON-RPC 通知（无 id，不等待响应） */
  private sendStdioNotification(id: string, method: string, params: unknown): void {
    const meta = this.metas.get(id)
    if (!meta?.process?.stdin) return

    const notification = {
      jsonrpc: '2.0',
      method,
      params,
    }
    try {
      meta.process.stdin.write(JSON.stringify(notification) + '\n')
    } catch {
      // 忽略通知写入错误
    }
  }

  // --------------------------------------------------
  // http 通信
  // --------------------------------------------------

  /** 发送 http JSON-RPC 请求到 {url}/{method} */
  private async sendHttpRequest(id: string, method: string, params: unknown): Promise<unknown> {
    const meta = this.metas.get(id)
    if (!meta?.url) {
      throw new Error('http 连接未就绪：缺少 URL')
    }

    const rpcId = meta.nextId++
    const req: JsonRpcRequest = {
      jsonrpc: '2.0',
      id: rpcId,
      method,
      params,
    }

    // 简化实现：POST 到 {url}/{method}
    // 兼容 REST 风格端点（如 /tools/list、/tools/call）
    const endpoint = `${meta.url}/${method}`
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: injectTraceHeaders(getTraceContext(), { 'Content-Type': 'application/json' }),
      body: JSON.stringify(req),
      signal: AbortSignal.timeout(TIMEOUT.MCP),
    })

    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}: ${resp.statusText}`)
    }

    const text = await resp.text()
    let data: unknown
    try {
      data = JSON.parse(text)
    } catch {
      throw new Error(`http 响应非 JSON: ${text.slice(0, 200)}`)
    }

    // 兼容两种响应格式：
    // 1. JSON-RPC: { jsonrpc, id, result, error }
    // 2. REST: { tools: [...] } 或直接返回结果
    const rpcResp = data as JsonRpcResponse
    if (rpcResp && typeof rpcResp === 'object' && 'jsonrpc' in rpcResp) {
      if (rpcResp.error) {
        throw new Error(rpcResp.error.message)
      }
      return rpcResp.result
    }
    return data
  }

  // --------------------------------------------------
  // 工具列表解析
  // --------------------------------------------------

  /** 解析 tools/list 响应为 McpTool 数组 */
  private parseToolsResult(result: unknown): McpTool[] {
    if (!result || typeof result !== 'object') return []

    // 兼容 { tools: [...] } 和 [...] 两种格式
    const toolsField = (result as { tools?: unknown }).tools
    const arr = Array.isArray(toolsField)
      ? toolsField
      : Array.isArray(result)
        ? result
        : []

    return arr
      .filter((t): t is Record<string, unknown> => typeof t === 'object' && t !== null)
      .map((t) => ({
        name: String(t.name ?? ''),
        description: String(t.description ?? ''),
        inputSchema: t.inputSchema ?? {},
      }))
      .filter((t) => t.name)
  }

  // --------------------------------------------------
  // 状态与错误处理
  // --------------------------------------------------

  /** 标记连接为错误状态 */
  private markError(id: string, message: string): void {
    const conn = this.connections.get(id)
    if (conn) {
      conn.status = 'error'
      conn.lastError = message
    }
  }

  /** 拒绝指定连接的所有待处理请求 */
  private rejectAllPending(id: string, error: Error): void {
    const meta = this.metas.get(id)
    if (!meta) return
    for (const pending of meta.pending.values()) {
      pending.reject(error)
    }
    meta.pending.clear()
  }

  // --------------------------------------------------
  // JSON 安全解析
  // --------------------------------------------------

  /** 安全解析 JSON 数组，失败返回空数组 */
  private safeParseJsonArray<T>(raw: string | null | undefined): T[] {
    if (!raw) return []
    try {
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }

  /** 安全解析 JSON 对象，失败返回空对象 */
  private safeParseJsonObject<T>(raw: string | null | undefined): T {
    if (!raw) return {} as T
    try {
      const parsed = JSON.parse(raw)
      return (parsed && typeof parsed === 'object' ? parsed : {}) as T
    } catch {
      return {} as T
    }
  }
}

// ----------------------------------------------------
// 导出单例
// ----------------------------------------------------

const globalForMcp = globalThis as unknown as {
  __tagentMcpClientManager?: McpClientManager
}
export const mcpClientManager = globalForMcp.__tagentMcpClientManager ?? new McpClientManager()
if (process.env.NODE_ENV !== 'production') {
  globalForMcp.__tagentMcpClientManager = mcpClientManager
}
