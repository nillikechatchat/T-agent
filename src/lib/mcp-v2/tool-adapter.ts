// ====================================================
// MCP Tool -> BuiltinTool 适配器
// 将 MCP 服务器暴露的工具适配为内置工具系统可调度的格式
// ====================================================

import { db } from '@/lib/db'
import { McpV2Client } from './client'
import type {
  McpTool,
  McpJsonSchema,
  McpV2Transport,
  McpBuiltinToolMeta,
} from './types'
import type { ToolParameter, ToolDefinition, BuiltinTool, ToolCallResult } from '@/lib/tools'

// 客户端缓存：挂在 globalThis 上避免 Next.js HMR 重载泄露 stdio 子进程
const globalForMcpV2 = globalThis as unknown as {
  __tagentMcpV2ClientCache?: Map<string, { client: McpV2Client; fingerprint: string }>
}
const clientCache =
  globalForMcpV2.__tagentMcpV2ClientCache ??
  new Map<string, { client: McpV2Client; fingerprint: string }>()
if (process.env.NODE_ENV !== 'production') {
  globalForMcpV2.__tagentMcpV2ClientCache = clientCache
}

function getOrCreateClient(
  serverId: string,
  name: string,
  transport: McpV2Transport,
  command: string,
  args: string[],
  url: string,
  env: Record<string, string>,
): McpV2Client {
  const key = `${serverId}:${transport}`
  const hasConfig = Boolean(command || args.length > 0 || url || Object.keys(env).length > 0)
  const existing = clientCache.get(key)
  if (!hasConfig && existing) {
    return existing.client
  }
  const fingerprint = JSON.stringify({ transport, command, args, url, env })
  if (existing && existing.fingerprint === fingerprint) {
    return existing.client
  }
  if (existing) {
    existing.client.disconnect().catch(() => {})
    clientCache.delete(key)
  }
  const client = new McpV2Client({
    transport,
    command: command || undefined,
    args: args.length > 0 ? args : undefined,
    url: url || undefined,
    env: Object.keys(env).length > 0 ? env : undefined,
  })
  clientCache.set(key, { client, fingerprint })
  return client
}

// ====================================================
// JSON Schema -> ToolParameter[] 转换
// ====================================================

function convertJsonSchema(schema: McpJsonSchema): ToolParameter[] {
  if (!schema.properties) return []

  const params: ToolParameter[] = []
  const required = new Set(schema.required || [])

  for (const [name, prop] of Object.entries(schema.properties)) {
    const param: ToolParameter = {
      name,
      type: mapJsonType(prop.type),
      description: prop.description || '',
      required: required.has(name),
    }
    params.push(param)
  }

  return params
}

function mapJsonType(jsonType: string): 'string' | 'number' | 'boolean' {
  switch (jsonType) {
    case 'number':
    case 'integer':
      return 'number'
    case 'boolean':
      return 'boolean'
    default:
      return 'string'
  }
}

// ====================================================
// MCP 工具 -> BuiltinTool 适配
// ====================================================

function adaptMcpTool(
  mcpTool: McpTool,
  serverId: string,
  serverName: string,
  transport: McpV2Transport,
  streamEnabled: boolean,
  command: string,
  args: string[],
  url: string,
  env: Record<string, string>,
): BuiltinTool {
  const client = getOrCreateClient(serverId, serverName, transport, command, args, url, env)

  const execute: BuiltinTool['execute'] = async (
    _agentId: string,
    toolArgs: Record<string, unknown>,
  ): Promise<ToolCallResult> => {
    try {
      const results: string[] = []
      for await (const chunk of client.callTool(mcpTool.name, toolArgs)) {
        const text = chunk.content
          .filter((c) => c.type === 'text')
          .map((c) => c.text)
          .join('\n')
        if (text) results.push(text)
      }
      const output = results.join('\n')
      return { success: !output.startsWith('Error:'), output }
    } catch (e) {
      return { success: false, output: '', error: (e as Error).message }
    }
  }

  const definition: ToolDefinition & { _meta?: McpBuiltinToolMeta } = {
    name: mcpTool.name,
    description: mcpTool.description ? `[MCP:${serverName}] ${mcpTool.description}` : `[MCP:${serverName}] ${mcpTool.name}`,
    parameters: convertJsonSchema(mcpTool.inputSchema),
    category: 'mcp',
    _meta: {
      source: 'mcp',
      serverId,
      serverName,
      transport,
      streamEnabled,
    },
  }

  return { definition, execute }
}

// ====================================================
// 批量加载 MCP 工具
// ====================================================

export interface McpToolLoadResult {
  tools: BuiltinTool[]
  errors: Array<{ serverId: string; name: string; error: string }>
}

export async function loadMcpToolsForAgent(_agentId: string): Promise<McpToolLoadResult> {
  const servers = await db.mcpServer.findMany({
    where: { enabled: true },
    select: {
      id: true,
      name: true,
      transport: true,
      command: true,
      args: true,
      url: true,
      env: true,
      tools: true,
      status: true,
      streamEnabled: true,
    },
  })

  const result: McpToolLoadResult = { tools: [], errors: [] }

  for (const server of servers) {
    const transport = server.transport as McpV2Transport
    const isConnected = server.status === 'connected'
    let toolList: McpTool[] = []

    // 已连接的服务器从已缓存的工具列表中获取
    try {
      toolList = JSON.parse(server.tools || '[]')
    } catch {
      toolList = []
    }

    if (toolList.length === 0) continue

    let parsedArgs: string[] = []
    try { parsedArgs = JSON.parse(server.args || '[]') } catch { /* ignore */ }
    let parsedEnv: Record<string, string> = {}
    try { parsedEnv = JSON.parse(server.env || '{}') } catch { /* ignore */ }

    const streamEnabled = server.streamEnabled !== false

    for (const mcpTool of toolList) {
      try {
        const builtin = adaptMcpTool(
          mcpTool,
          server.id,
          server.name,
          transport,
          streamEnabled,
          server.command,
          parsedArgs,
          server.url,
          parsedEnv,
        )
        result.tools.push(builtin)
      } catch (e) {
        result.errors.push({
          serverId: server.id,
          name: mcpTool.name,
          error: (e as Error).message,
        })
      }
    }
  }

  return result
}

// ====================================================
// MCP 工具流式执行（供 hermes.ts 使用）
// ====================================================

export interface McpStreamChunk {
  type: 'tool_progress'
  toolName: string
  content: string
}

export async function* executeMcpToolStream(
  _agentId: string,
  toolName: string,
  args: Record<string, unknown>,
  serverId: string,
  serverName: string,
  transport: McpV2Transport,
): AsyncGenerator<McpStreamChunk, string> {
  const client = getOrCreateClient(serverId, serverName, transport, '', [], '', {})
  const results: string[] = []
  for await (const chunk of client.callTool(toolName, args)) {
    const text = chunk.content
      .filter((c) => c.type === 'text')
      .map((c) => c.text)
      .join('\n')
    if (text) {
      yield { type: 'tool_progress', toolName, content: text }
      results.push(text)
    }
  }
  return results.join('\n')
}

// ====================================================
// 缓存管理
// ====================================================

export function disconnectMcpV2Client(serverId: string, transport: McpV2Transport): void {
  const key = `${serverId}:${transport}`
  const entry = clientCache.get(key)
  if (entry) {
    entry.client.disconnect().catch(() => {})
    clientCache.delete(key)
  }
}

export function disconnectAllMcpV2Clients(): void {
  for (const [key, entry] of clientCache) {
    entry.client.disconnect().catch(() => {})
    clientCache.delete(key)
  }
}

export function getMcpV2ClientCache(): ReadonlyMap<string, McpV2Client> {
  return new Map(Array.from(clientCache.entries()).map(([key, entry]) => [key, entry.client]))
}
