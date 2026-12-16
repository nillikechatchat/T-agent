// ====================================================
// Remote Sandbox Provider：HTTP 远程沙箱（E2B 风格）
// 通过远端沙箱网关执行命令与文件操作，适用于 Windows 开发机、
// 无特权容器与多租户隔离部署，无需本机 Firecracker/Docker。
// ====================================================

import { randomUUID } from 'crypto'
import type {
  Sandbox,
  SandboxProvider,
  SandboxOptions,
  ExecuteOptions,
  ExecuteResult,
  FileEntry,
  SandboxProviderType,
} from './sandbox-provider'
import { registerSandboxProvider } from './sandbox-provider'

interface RemoteSandboxProviderConfig {
  baseUrl: string
  token?: string
  timeoutMs?: number
}

export const REMOTE_PROVIDER_TYPE: SandboxProviderType = 'remote'

function normalizeRemoteBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/$/, '')
  if (!trimmed) {
    throw new Error('Remote sandbox baseUrl 未配置')
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new Error(`Remote sandbox baseUrl 无效: ${trimmed}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Remote sandbox baseUrl 仅支持 http/https: ${parsed.protocol}`)
  }
  return trimmed
}

class RemoteSandbox implements Sandbox {
  readonly id: string
  readonly providerType = REMOTE_PROVIDER_TYPE
  private config: RemoteSandboxProviderConfig

  constructor(id: string, config: RemoteSandboxProviderConfig) {
    this.id = id
    this.config = config
  }

  private async call<T>(path: string, body: Record<string, unknown>, timeoutMs?: number): Promise<T> {
    const baseUrl = normalizeRemoteBaseUrl(this.config.baseUrl)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs ?? this.config.timeoutMs ?? 30_000)
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.config.token ? { authorization: `Bearer ${this.config.token}` } : {}),
        },
        body: JSON.stringify({ sandboxId: this.id, ...body }),
        signal: controller.signal,
      })
      if (!response.ok) {
        throw new Error(`Remote sandbox HTTP ${response.status}`)
      }
      return (await response.json()) as T
    } finally {
      clearTimeout(timer)
    }
  }

  async execute(command: string, options?: ExecuteOptions): Promise<ExecuteResult> {
    const startedAt = Date.now()
    try {
      const result = await this.call<{
        stdout?: string
        stderr?: string
        exitCode?: number
        truncated?: boolean
      }>('/exec', {
        command,
        timeout: options?.timeout || 30_000,
        maxOutput: options?.maxOutput || 1_048_576,
        cwd: options?.cwd,
        env: options?.env,
      }, (options?.timeout || 30_000) + 5_000)
      return {
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        exitCode: result.exitCode ?? 0,
        duration: Date.now() - startedAt,
        truncated: result.truncated ?? false,
      }
    } catch (error) {
      return {
        stdout: '',
        stderr: (error as Error).message,
        exitCode: 1,
        duration: Date.now() - startedAt,
        truncated: false,
      }
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    await this.call('/files/write', { path, content })
  }

  async readFile(path: string): Promise<string> {
    const result = await this.call<{ content?: string }>('/files/read', { path })
    return result.content || ''
  }

  async listFiles(path?: string): Promise<FileEntry[]> {
    const result = await this.call<{ entries?: FileEntry[] }>('/files/list', { path: path || '/' })
    return result.entries || []
  }

  async destroy(): Promise<void> {
    await this.call('/destroy', {}).catch(() => {})
  }
}

export class RemoteSandboxProvider implements SandboxProvider {
  readonly type = REMOTE_PROVIDER_TYPE
  isAvailable = false
  private config: RemoteSandboxProviderConfig

  constructor(config?: RemoteSandboxProviderConfig) {
    this.config = {
      baseUrl: config?.baseUrl || process.env.REMOTE_SANDBOX_URL || '',
      token: config?.token || process.env.REMOTE_SANDBOX_TOKEN,
      timeoutMs: config?.timeoutMs,
    }
  }

  async createSandbox(options: SandboxOptions): Promise<Sandbox> {
    const baseUrl = normalizeRemoteBaseUrl(this.config.baseUrl)
    const id = `remote-${options.agentId}-${randomUUID().slice(0, 8)}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 15_000)
    try {
      const response = await fetch(`${baseUrl}/create`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(this.config.token ? { authorization: `Bearer ${this.config.token}` } : {}),
        },
        body: JSON.stringify({
          sandboxId: id,
          agentId: options.agentId,
          workingDir: options.workingDir,
          allowNetwork: options.allowNetwork ?? false,
        }),
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`Remote sandbox create HTTP ${response.status}`)
    } finally {
      clearTimeout(timer)
    }
    return new RemoteSandbox(id, this.config)
  }

  async healthCheck(): Promise<boolean> {
    if (!this.config.baseUrl) return false
    try {
      const baseUrl = normalizeRemoteBaseUrl(this.config.baseUrl)
      const response = await fetch(`${baseUrl}/health`, {
        headers: this.config.token ? { authorization: `Bearer ${this.config.token}` } : {},
        signal: AbortSignal.timeout(5_000),
      })
      this.isAvailable = response.ok
      return response.ok
    } catch {
      this.isAvailable = false
      return false
    }
  }
}

/** 按环境变量注册远程沙箱提供者（未配置则跳过） */
export function initRemoteSandboxProvider(): void {
  if (!process.env.REMOTE_SANDBOX_URL) return
  const registry = globalThis as unknown as { __tagentRemoteSandboxRegistered?: boolean }
  if (registry.__tagentRemoteSandboxRegistered) return
  registerSandboxProvider(new RemoteSandboxProvider())
  registry.__tagentRemoteSandboxRegistered = true
}

initRemoteSandboxProvider()
