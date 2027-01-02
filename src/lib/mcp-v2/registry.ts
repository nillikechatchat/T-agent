// ====================================================
// MCP Registry 发现客户端
// 从 MCP Registry API 搜索、安装和更新 MCP 服务器
// ====================================================

import { db } from '@/lib/db'
import type { RegistryEntry, RegistryServerDetail, UpdateInfo } from './types'

const DEFAULT_REGISTRY_URL = 'https://registry.modelcontextprotocol.io'
const MAX_SEARCH_QUERY_LENGTH = 120
const MAX_SEARCH_CATEGORY_LENGTH = 64

interface RegistrySearchResponse {
  servers: RegistryEntry[]
  total: number
}

export class McpRegistryClient {
  private baseUrl: string

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || DEFAULT_REGISTRY_URL
  }

  async search(query: string, category?: string): Promise<RegistryEntry[]> {
    const params = new URLSearchParams()
    const safeQuery = (query || '').trim().slice(0, MAX_SEARCH_QUERY_LENGTH)
    const safeCategory = (category || '').trim().slice(0, MAX_SEARCH_CATEGORY_LENGTH)
    if (safeQuery) params.set('q', safeQuery)
    if (safeCategory) params.set('category', safeCategory)

    try {
      const resp = await fetch(`${this.baseUrl}/api/servers/search?${params.toString()}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      })
      if (!resp.ok) throw new Error(`Registry HTTP ${resp.status}`)
      const data: RegistrySearchResponse = await resp.json()
      return data.servers || []
    } catch {
      return []
    }
  }

  async getServerDetail(id: string): Promise<RegistryServerDetail | null> {
    try {
      const resp = await fetch(`${this.baseUrl}/api/servers/${id}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10_000),
      })
      if (!resp.ok) return null
      return await resp.json()
    } catch {
      return null
    }
  }

  async install(entry: RegistryEntry): Promise<{ id: string; name: string }> {
    const detail = await this.getServerDetail(entry.id)
    const configExample = detail?.configExample || entry.configExample || {}

    const installCommand = typeof configExample === 'object' && 'command' in configExample
      ? String((configExample as Record<string, unknown>).command)
      : (entry.installCommand || '')

    const existing = await db.mcpServer.findUnique({ where: { name: entry.name } })
    if (existing) {
      return { id: existing.id, name: existing.name }
    }

    const server = await db.mcpServer.create({
      data: {
        name: entry.name,
        description: entry.description,
        transport: 'stdio',
        command: installCommand,
        args: '[]',
        url: '',
        env: '{}',
        enabled: false,
        autoConnect: false,
        status: 'disconnected',
        registryId: entry.id,
        registryUrl: entry.source,
        version: entry.version,
        streamEnabled: true,
        healthStatus: 'unknown',
      },
    })

    return { id: server.id, name: server.name }
  }

  async checkUpdates(serverId: string): Promise<UpdateInfo | null> {
    const server = await db.mcpServer.findUnique({
      where: { id: serverId },
      select: { registryId: true, version: true },
    })
    if (!server?.registryId) return null

    try {
      const detail = await this.getServerDetail(server.registryId)
      if (!detail) return null

      return {
        hasUpdate: detail.version !== server.version,
        currentVersion: server.version || 'unknown',
        latestVersion: detail.version,
        changelog: detail.changelog || '',
      }
    } catch {
      return null
    }
  }

  /** 批量检查所有已安装的 MCP 服务器更新 */
  async checkAllUpdates(): Promise<Array<{ serverId: string; name: string; update: UpdateInfo | null }>> {
    const servers = await db.mcpServer.findMany({
      where: { registryId: { not: null } },
      select: { id: true, name: true },
    })

    const results: Array<{ serverId: string; name: string; update: UpdateInfo | null }> = []
    for (const server of servers) {
      const update = await this.checkUpdates(server.id)
      results.push({ serverId: server.id, name: server.name, update })
    }
    return results
  }
}

export const mcpRegistry = new McpRegistryClient()
