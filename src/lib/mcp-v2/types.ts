// ====================================================
// MCP v2 类型定义
// 升级版 MCP 协议：支持 Streamable HTTP、Registry 发现
// 对齐 MCP 2024-11-05 规范 + Streamable HTTP 扩展
// ====================================================

// ----------------------------------------------------
// 传输方式
// ----------------------------------------------------

export type McpV2Transport = 'stdio' | 'streamable-http' | 'sse'

// ----------------------------------------------------
// MCP 工具描述
// ----------------------------------------------------

export interface McpTool {
  name: string
  description: string
  inputSchema: McpJsonSchema
}

export interface McpJsonSchema {
  type: string
  properties?: Record<string, McpJsonProperty>
  required?: string[]
  additionalProperties?: boolean
}

export interface McpJsonProperty {
  type: string
  description?: string
  enum?: string[]
  default?: unknown
}

// ----------------------------------------------------
// 服务器能力声明
// ----------------------------------------------------

export interface ServerCapabilities {
  protocolVersion: string
  serverInfo: {
    name: string
    version: string
  }
  tools?: { listChanged?: boolean }
  resources?: { subscribe?: boolean; listChanged?: boolean }
  prompts?: { listChanged?: boolean }
}

// ----------------------------------------------------
// 工具调用结果
// ----------------------------------------------------

export interface McpToolResult {
  content: Array<{
    type: 'text' | 'image' | 'resource'
    text?: string
    data?: string
    mimeType?: string
  }>
  isError?: boolean
}

// ----------------------------------------------------
// MCP 资源
// ----------------------------------------------------

export interface McpResource {
  uri: string
  name: string
  description?: string
  mimeType?: string
}

export interface McpResourceContent {
  uri: string
  mimeType?: string
  text?: string
  blob?: string
}

// ----------------------------------------------------
// MCP Registry
// ----------------------------------------------------

export interface RegistryEntry {
  id: string
  name: string
  displayName: string
  description: string
  category: string
  version: string
  installCommand?: string
  configExample?: Record<string, unknown>
  capabilities: string[]
  popularity: number
  source: string
}

export interface RegistryServerDetail extends RegistryEntry {
  tools: McpTool[]
  resources: McpResource[]
  changelog: string
}

export interface UpdateInfo {
  hasUpdate: boolean
  currentVersion: string
  latestVersion: string
  changelog: string
}

// ----------------------------------------------------
// 客户端配置
// ----------------------------------------------------

export interface McpV2ClientOptions {
  transport: McpV2Transport
  url?: string
  command?: string
  args?: string[]
  env?: Record<string, string>
  connectTimeout?: number
  requestTimeout?: number
  // 服务端发起请求（MCP 2025-11 elicitation / sampling）的处理器
  onServerRequest?: McpServerRequestHandler
}

export interface McpServerRequest {
  id: number | string
  method: string
  params?: Record<string, unknown>
}

/**
 * 处理服务端发起的 JSON-RPC 请求，返回值作为 JSON-RPC result。
 * 返回 { error: string } 表示以错误码 -32601 回复（例如拒绝采样）。
 */
export type McpServerRequestHandler = (
  request: McpServerRequest
) => Promise<{ result: unknown } | { error: string } | void>

// ----------------------------------------------------
// 连接状态
// ----------------------------------------------------

export type McpConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'degraded'
  | 'error'

export interface McpConnectionInfo {
  id: string
  name: string
  transport: McpV2Transport
  status: McpConnectionStatus
  tools: McpTool[]
  resources: McpResource[]
  lastError: string
  healthStatus: 'healthy' | 'degraded' | 'unhealthy' | 'unknown'
  lastHealthCheck: string | null
}

// ----------------------------------------------------
// JSON-RPC 2.0 协议类型
// ----------------------------------------------------

export interface JsonRpcRequest {
  jsonrpc: '2.0'
  id: number
  method: string
  params?: unknown
}

export interface JsonRpcNotification {
  jsonrpc: '2.0'
  method: string
  params?: unknown
}

export interface JsonRpcResponse {
  jsonrpc: '2.0'
  id: number
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

// ----------------------------------------------------
// 工具适配器扩展类型
// ----------------------------------------------------

export interface McpBuiltinToolMeta {
  source: 'mcp'
  serverId: string
  serverName: string
  transport: McpV2Transport
  /** 是否支持流式结果 */
  streamEnabled: boolean
}

export interface BuiltinToolMeta {
  source: 'builtin'
}
