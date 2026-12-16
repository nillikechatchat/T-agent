// ====================================================
// 沙箱提供者接口
// 定义代码执行沙箱的统一抽象，支持 Firecracker / Docker / Remote / Local 四种提供者
// ====================================================

// ----------------------------------------------------
// 核心接口
// ----------------------------------------------------

export interface SandboxOptions {
  agentId: string
  timeout?: number          // 沙箱空闲超时，默认 300s
  workingDir?: string       // 工作目录
  env?: Record<string, string>
  allowNetwork?: boolean    // 默认 false，是否允许网络访问
}

export interface ExecuteOptions {
  cwd?: string
  env?: Record<string, string>
  timeout?: number          // 命令执行超时，默认 30s
  maxOutput?: number        // 最大输出字节数，默认 1MB
  allowNetwork?: boolean    // 默认 false
}

export interface ExecuteResult {
  stdout: string
  stderr: string
  exitCode: number
  duration: number
  truncated: boolean
}

export interface FileEntry {
  name: string
  path: string
  isDirectory: boolean
  size: number
}

export interface Sandbox {
  readonly id: string
  readonly providerType: SandboxProviderType
  execute(command: string, options?: ExecuteOptions): Promise<ExecuteResult>
  writeFile(path: string, content: string): Promise<void>
  readFile(path: string): Promise<string>
  listFiles(path?: string): Promise<FileEntry[]>
  destroy(): Promise<void>
}

export type SandboxProviderType = 'firecracker' | 'docker' | 'local' | 'remote'

export interface SandboxProvider {
  readonly type: SandboxProviderType
  createSandbox(options: SandboxOptions): Promise<Sandbox>
  healthCheck(): Promise<boolean>
  readonly isAvailable: boolean
}

// ----------------------------------------------------
// 提供者注册表
// ----------------------------------------------------

const providerRegistry = new Map<SandboxProviderType, SandboxProvider>()

export function registerSandboxProvider(provider: SandboxProvider): void {
  providerRegistry.set(provider.type, provider)
}

export function getSandboxProvider(type: SandboxProviderType): SandboxProvider | undefined {
  return providerRegistry.get(type)
}

export function getAvailableProviders(): SandboxProvider[] {
  return Array.from(providerRegistry.values())
}

// ----------------------------------------------------
// 自动选择提供者（优先 Firecracker → Docker → Remote → Local）
// ----------------------------------------------------

const PROVIDER_FALLBACK_ORDER: SandboxProviderType[] = ['firecracker', 'docker', 'remote', 'local']

/**
 * 自定义错误类，用于表示没有可用沙箱提供者，供调用方 instanceof 检测降级
 */
export class NoSandboxProviderError extends Error {
  constructor() {
    super('没有可用的沙箱提供者')
    this.name = 'NoSandboxProviderError'
  }
}

export async function getBestSandboxProvider(
  agentId: string,
  preferredType?: SandboxProviderType,
): Promise<SandboxProvider> {
  // 查询 agent 专属沙箱配置优先
  let configPreferredType = preferredType
  let hasAgentFirecracker = false
  try {
    const { db } = await import('@/lib/db')
    const config = await db.sandboxConfig.findUnique({ where: { agentId } })
    if (config?.provider) {
      configPreferredType = config.provider as SandboxProviderType
    }
    hasAgentFirecracker = Boolean(config?.firecrackerKernelPath || config?.firecrackerRootfsPath)
  } catch {}

  const ordered = configPreferredType
    ? [configPreferredType, ...PROVIDER_FALLBACK_ORDER.filter((t) => t !== configPreferredType)]
    : PROVIDER_FALLBACK_ORDER

  for (const type of ordered) {
    const provider = providerRegistry.get(type)
    if (!provider) continue
    try {
      if (type === 'firecracker' && hasAgentFirecracker) return provider
      if (await provider.healthCheck()) {
        return provider
      }
    } catch {
      // provider 不可用，继续降级
    }
  }

  throw new NoSandboxProviderError()
}

export function clearSandboxProviders(): void {
  providerRegistry.clear()
}
