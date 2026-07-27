// ====================================================
// 代码执行沙箱适配器
// E2B SDK 集成 + Docker 容器适配器 + 提供者初始化
// 与 tools.ts shell 工具集成，提供安全隔离的代码执行环境
// ====================================================

import { randomUUID } from 'crypto'
import { execFile } from 'child_process'
import { promisify } from 'util'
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
import { LocalSandboxProvider } from './sandbox-fallback'
import { decryptApiKey, encryptApiKey, isEncrypted } from './crypto'

const execFileAsync = promisify(execFile)

// ====================================================
// E2B 沙箱提供者
// ====================================================

class E2bSandboxWrapper implements Sandbox {
  readonly providerType: SandboxProviderType = 'e2b'
  readonly id: string

  constructor(private sb: unknown) {
    this.id = randomUUID()
  }

  async execute(command: string, options?: ExecuteOptions): Promise<ExecuteResult> {
    const start = Date.now()
    try {
      const sb = this.sb as { process: { start(opts: Record<string, unknown>): Promise<{ wait(): Promise<{ stdout: string; stderr: string; exitCode: number }> }> } }
      const proc = await sb.process.start({
        cmd: command,
        cwd: options?.cwd || '/home/user',
        envVars: options?.env,
        timeout: options?.timeout || 30_000,
      })
      const result = await proc.wait()
      return {
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        exitCode: result.exitCode,
        duration: Date.now() - start,
        truncated: false,
      }
    } catch (e) {
      return {
        stdout: '',
        stderr: (e as Error).message,
        exitCode: 1,
        duration: Date.now() - start,
        truncated: false,
      }
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    const sb = this.sb as { filesystem: { write(path: string, content: string): Promise<void> } }
    await sb.filesystem.write(path, content)
  }

  async readFile(path: string): Promise<string> {
    const sb = this.sb as { filesystem: { read(path: string): Promise<string> } }
    return sb.filesystem.read(path)
  }

  async listFiles(_path?: string): Promise<FileEntry[]> {
    return []
  }

  async destroy(): Promise<void> {
    try {
      const sb = this.sb as { kill(): Promise<void> }
      await sb.kill()
    } catch (e) {
      const { createNamedLogger } = await import('@/lib/logger')
      createNamedLogger('sandbox').warn('E2B 沙箱销毁失败', { error: (e as Error).message })
    }
  }
}

export class E2bSandboxProvider implements SandboxProvider {
  readonly type: SandboxProviderType = 'e2b'
  isAvailable = false
  private apiKey = ''
  private template = 'base'

  constructor(apiKey?: string, template?: string) {
    if (apiKey) this.apiKey = apiKey
    if (template) this.template = template
  }

  async createSandbox(options: SandboxOptions): Promise<Sandbox> {
    try {
      // 可选依赖使用变量动态导入，避免未安装 SDK 时影响应用构建。
      const packageName = 'e2b'
      const e2bModule = await import(packageName).catch(() => null)
      if (!e2bModule?.Sandbox) {
        throw new Error('e2b SDK 未安装，请运行 npm install e2b')
      }
      const db = (await import('@/lib/db')).db
      const config = await db.sandboxConfig.findUnique({
        where: { agentId: options.agentId },
        select: { e2bApiKey: true, e2bTemplate: true },
      })
      const apiKey = config?.e2bApiKey ? decryptApiKey(config.e2bApiKey) : this.apiKey || process.env.E2B_API_KEY || ''
      if (config?.e2bApiKey && !isEncrypted(config.e2bApiKey)) {
        await db.sandboxConfig.update({
          where: { agentId: options.agentId },
          data: { e2bApiKey: encryptApiKey(config.e2bApiKey) },
        })
      }
      if (!apiKey) throw new Error('E2B_API_KEY 未配置')

      const sb = await e2bModule.Sandbox.create({
        apiKey,
        template: config?.e2bTemplate || this.template,
        timeoutMs: (options.timeout || 300_000),
      })
      return new E2bSandboxWrapper(sb)
    } catch (e) {
      throw new Error(`E2B 沙箱创建失败: ${(e as Error).message}`)
    }
  }

  async healthCheck(): Promise<boolean> {
    if (this.isAvailable) return true
    try {
      const packageName = 'e2b'
      const e2bModule = await import(packageName).catch(() => null)
      const apiKey = this.apiKey || process.env.E2B_API_KEY || ''
      if (!e2bModule?.Sandbox || !apiKey) return false
      this.isAvailable = true
      return true
    } catch {
      return false
    }
  }
}

// ====================================================
// Docker 容器沙箱提供者
// ====================================================

class DockerSandbox implements Sandbox {
  readonly id: string
  readonly providerType: SandboxProviderType = 'docker'
  private containerId: string

  constructor(containerId: string) {
    this.id = randomUUID()
    this.containerId = containerId
  }

  async execute(command: string, options?: ExecuteOptions): Promise<ExecuteResult> {
    const start = Date.now()
    try {
      const args = ['exec', this.containerId, 'sh', '-c', command]
      const result = await execFileAsync('docker', args, {
        timeout: options?.timeout || 30_000,
        maxBuffer: options?.maxOutput || 1_048_576,
      })
      return {
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        exitCode: 0,
        duration: Date.now() - start,
        truncated: false,
      }
    } catch (e) {
      const err = e as { stdout?: string; stderr?: string; killed?: boolean; code?: number }
      return {
        stdout: err.stdout || '',
        stderr: err.stderr || (e as Error).message,
        exitCode: err.code ?? 1,
        duration: Date.now() - start,
        truncated: err.killed || false,
      }
    }
  }

  async writeFile(path: string, content: string): Promise<void> {
    const input = Buffer.from(content)
    const proc = execFile('docker', ['exec', '-i', this.containerId, 'tee', path],
      { maxBuffer: 10_485_760 })
    await new Promise<void>((resolve, reject) => {
      proc.on('close', (code) => code === 0 ? resolve() : reject(new Error(`docker exec tee exit ${code}`)))
      proc.on('error', reject)
      if (!proc.stdin) {
        reject(new Error('docker exec 未提供标准输入'))
        return
      }
      proc.stdin.end(input)
    })
  }

  async readFile(path: string): Promise<string> {
    const result = await execFileAsync('docker', ['exec', this.containerId, 'cat', path], {
      maxBuffer: 10_485_760,
    })
    return result.stdout || ''
  }

  async listFiles(path?: string): Promise<FileEntry[]> {
    const result = await execFileAsync('docker', ['exec', this.containerId, 'find', path || '/workspace', '-maxdepth', '1', '-type', 'f', '-printf', '%f\t%s\n'], {
      maxBuffer: 1_048_576,
    })
    const lines = (result.stdout || '').trim().split('\n').filter(Boolean)
    return lines.map((line) => {
      const [name, sizeStr] = line.split('\t')
      return { name: name || '', path: `${path || '/workspace'}/${name || ''}`, isDirectory: false, size: parseInt(sizeStr || '0', 10) }
    })
  }

  async destroy(): Promise<void> {
    try {
      await execFileAsync('docker', ['rm', '-f', this.containerId], { timeout: 10_000 })
    } catch { /* ignore */ }
  }
}

export class DockerSandboxProvider implements SandboxProvider {
  readonly type: SandboxProviderType = 'docker'
  isAvailable = false
  private image = 'alpine:latest'

  constructor(image?: string) {
    if (image) this.image = image
  }

  async createSandbox(options: SandboxOptions): Promise<Sandbox> {
    const workdir = options.workingDir || '/workspace'
    const result = await execFileAsync('docker', [
      'run', '-d', '--rm',
      '--name', `t-agent-sandbox-${options.agentId}`,
      '--network', options.allowNetwork ? 'bridge' : 'none',
      '-w', workdir,
      this.image,
      'sleep', 'infinity',
    ], { timeout: 15_000 })

    const containerId = (result.stdout || '').trim()
    if (!containerId) throw new Error('Docker 容器创建失败：未返回容器 ID')
    return new DockerSandbox(containerId)
  }

  async healthCheck(): Promise<boolean> {
    if (this.isAvailable) return true
    try {
      await execFileAsync('docker', ['info'], { timeout: 5_000 })
      this.isAvailable = true
      return true
    } catch {
      return false
    }
  }
}

// ====================================================
// 提供者初始化
// ====================================================

let initialized = false

export function initSandboxProviders(e2bApiKey?: string, e2bTemplate?: string, dockerImage?: string): void {
  if (initialized) return
  registerSandboxProvider(new E2bSandboxProvider(e2bApiKey, e2bTemplate))
  registerSandboxProvider(new DockerSandboxProvider(dockerImage))
  registerSandboxProvider(new LocalSandboxProvider())
  initialized = true
}

// 延迟初始化：模块首次使用时自动注册
initSandboxProviders()
