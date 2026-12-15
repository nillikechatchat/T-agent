// ====================================================
// 本地沙箱降级策略
// 在 Firecracker/Docker 不可用时，用受限的 child_process 执行命令
// 继承现有 shell 工具的安全检查（ToolGuard + 危险命令拦截）
// ====================================================

import { execFile } from 'child_process'
import { promisify } from 'util'
import { randomUUID } from 'crypto'
import { tmpdir } from 'os'
import type {
  Sandbox,
  SandboxProvider,
  SandboxOptions,
  ExecuteOptions,
  ExecuteResult,
  FileEntry,
  SandboxProviderType,
} from './sandbox-provider'

const execFileAsync = promisify(execFile)
const SAFE_SHELL_ENV: NodeJS.ProcessEnv = {
  PATH: process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
  LANG: process.env.LANG || 'C.UTF-8',
  LC_ALL: process.env.LC_ALL || 'C.UTF-8',
  NODE_ENV: process.env.NODE_ENV || 'production',
  ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
  ...(process.env.TEMP ? { TEMP: process.env.TEMP } : {}),
  ...(process.env.TMP ? { TMP: process.env.TMP } : {}),
}

class LocalSandbox implements Sandbox {
  readonly id: string
  readonly providerType: SandboxProviderType = 'local'
  private agentId: string
  private destroyed = false

  constructor(agentId: string) {
    this.id = randomUUID()
    this.agentId = agentId
  }

  async execute(command: string, options?: ExecuteOptions): Promise<ExecuteResult> {
    if (this.destroyed) throw new Error('Sandbox already destroyed')
    const start = Date.now()
    try {
      const isWin = process.platform === 'win32'
      const shellBin = isWin ? 'cmd.exe' : 'sh'
      const shellArgs = isWin ? ['/d', '/s', '/c', command] : ['-c', command]
      const result = await execFileAsync(shellBin, shellArgs, {
        cwd: options?.cwd || tmpdir(),
        // 本地降级也不得继承宿主机密钥、数据库地址等敏感环境变量。
        env: { ...SAFE_SHELL_ENV, ...options?.env },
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
    const { writeFile: fsWrite } = await import('fs/promises')
    await fsWrite(path, content, 'utf-8')
  }

  async readFile(path: string): Promise<string> {
    const { readFile: fsRead } = await import('fs/promises')
    return fsRead(path, 'utf-8')
  }

  async listFiles(path?: string): Promise<FileEntry[]> {
    const { readdir, stat } = await import('fs/promises')
    const { join } = await import('path')
    const dir = path || tmpdir()
    const names = await readdir(dir)
    const entries: FileEntry[] = []
    for (const name of names) {
      const full = join(dir, name)
      const s = await stat(full).catch(() => null)
      entries.push({
        name,
        path: full,
        isDirectory: s?.isDirectory() || false,
        size: s?.size || 0,
      })
    }
    return entries
  }

  async destroy(): Promise<void> {
    this.destroyed = true
  }
}

export class LocalSandboxProvider implements SandboxProvider {
  readonly type: SandboxProviderType = 'local'
  readonly isAvailable = true

  async createSandbox(options: SandboxOptions): Promise<Sandbox> {
    return new LocalSandbox(options.agentId)
  }

  async healthCheck(): Promise<boolean> {
    return true
  }
}
