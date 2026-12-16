// ====================================================
// 代码执行沙箱适配器
// Firecracker microVM 集成 + Docker 容器适配器 + 提供者初始化
// 与 tools.ts shell 工具集成，提供安全隔离的代码执行环境
// ====================================================

import { randomUUID } from 'crypto'
import { execFile, spawn } from 'child_process'
import { promisify } from 'util'
import { existsSync, mkdirSync } from 'fs'
import { unlink } from 'fs/promises'
import { request as httpRequest } from 'http'
import { tmpdir } from 'os'
import { join } from 'path'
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
import { initRemoteSandboxProvider } from './sandbox-remote'
import { decryptApiKey } from './crypto'

const execFileAsync = promisify(execFile)
const TMP_DIR = join(tmpdir(), 't-agent-firecracker')

function ensureFirecrackerTmpDir(): void {
  if (!existsSync(TMP_DIR)) {
    mkdirSync(TMP_DIR, { recursive: true })
  }
}

// ====================================================
// Firecracker 通用工具
// ====================================================

function firecrackerApiRequest(socketPath: string, method: string, urlPath: string, body?: unknown): Promise<string> {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined
    const req = httpRequest(
      {
        socketPath,
        method,
        path: urlPath,
        headers: {
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': String(Buffer.byteLength(data)) } : {}),
        },
        timeout: 10_000,
      },
      (res) => {
        let body = ''
        res.on('data', (chunk: Buffer) => { body += chunk.toString() })
        res.on('end', () => {
          if (res.statusCode && res.statusCode >= 400) {
            reject(new Error(`Firecracker API ${method} ${urlPath} -> ${res.statusCode}: ${body}`))
          } else {
            resolve(body)
          }
        })
      }
    )
    req.on('error', reject)
    if (data) req.write(data)
    req.end()
  })
}

interface FirecrackerVmConfig {
  kernelPath: string
  rootfsPath: string
  socketPath: string
  pidPath: string
  logPath: string
  vmUser: string
  vmPassword: string
  vmIp: string
}

// ====================================================
// Firecracker 沙箱实现
// ====================================================

class FirecrackerSandbox implements Sandbox {
  readonly id: string
  readonly providerType: SandboxProviderType = 'firecracker'
  private config: FirecrackerVmConfig
  private process: ReturnType<typeof spawn> | null = null
  private destroyed = false

  constructor(config: FirecrackerVmConfig) {
    this.id = config.socketPath.split('/').pop() || randomUUID()
    this.config = config
  }

  async boot(): Promise<void> {
    if (this.process) return
    const { kernelPath, rootfsPath, socketPath, pidPath, logPath } = this.config

    if (!existsSync(kernelPath)) throw new Error(`Firecracker kernel not found: ${kernelPath}`)
    if (!existsSync(rootfsPath)) throw new Error(`Firecracker rootfs not found: ${rootfsPath}`)

    // 删除残留 socket
    await unlink(socketPath).catch(() => {})

    // 启动 firecracker 进程
    this.process = spawn('firecracker', ['--api-sock', socketPath, '--id', this.id], {
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
    })

    // 等待 socket 就绪
    await this.waitForSocket(socketPath, 5000)

    // 配置 VM
    await firecrackerApiRequest(socketPath, 'PUT', '/machine-config', {
      vcpu_count: 1,
      mem_size_mib: 512,
    })
    await firecrackerApiRequest(socketPath, 'PUT', '/boot-source', {
      kernel_image_path: kernelPath,
      boot_args: 'console=ttyS0 reboot=k panic=1 pci=off ip=dhcp',
    })
    await firecrackerApiRequest(socketPath, 'PUT', '/drives/rootfs', {
      drive_id: 'rootfs',
      path_on_host: rootfsPath,
      is_root_device: true,
      is_read_only: false,
    })

    // 启动 VM
    await firecrackerApiRequest(socketPath, 'PUT', '/actions', {
      action_type: 'InstanceStart',
    })

    // 等待 SSH 就绪
    await this.waitForSsh()
  }

  private async waitForSocket(socketPath: string, timeoutMs: number): Promise<void> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (existsSync(socketPath)) return
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error('Firecracker socket 未在超时内就绪')
  }

  private async waitForSsh(retries: number = 30): Promise<void> {
    const { vmIp, vmUser, vmPassword } = this.config
    for (let i = 0; i < retries; i++) {
      try {
        await execFileAsync('sshpass', [
          '-p', vmPassword,
          'ssh', '-o', 'StrictHostKeyChecking=no', '-o', 'ConnectTimeout=2',
          `${vmUser}@${vmIp}`, 'echo ok',
        ], { timeout: 5000 })
        return
      } catch {
        await new Promise((r) => setTimeout(r, 1000))
      }
    }
    throw new Error('Firecracker SSH 未在超时内就绪')
  }

  private sshExec(command: string, timeoutMs: number): Promise<{ stdout: string; stderr: string; code: number }> {
    const { vmIp, vmUser, vmPassword } = this.config
    return new Promise((resolve) => {
      const proc = spawn('sshpass', [
        '-p', vmPassword,
        'ssh', '-o', 'StrictHostKeyChecking=no',
        `${vmUser}@${vmIp}`, command,
      ], { timeout: timeoutMs, stdio: ['ignore', 'pipe', 'pipe'] })
      let stdout = ''
      let stderr = ''
      proc.stdout?.on('data', (d: Buffer) => { stdout += d.toString() })
      proc.stderr?.on('data', (d: Buffer) => { stderr += d.toString() })
      proc.on('close', (code) => resolve({ stdout, stderr, code: code ?? 1 }))
      proc.on('error', (e) => resolve({ stdout: '', stderr: e.message, code: 1 }))
    })
  }

  async execute(command: string, options?: ExecuteOptions): Promise<ExecuteResult> {
    if (this.destroyed) throw new Error('Sandbox already destroyed')
    const start = Date.now()
    const timeout = options?.timeout || 30_000
    try {
      const result = await this.sshExec(command, timeout)
      return {
        stdout: result.stdout || '',
        stderr: result.stderr || '',
        exitCode: result.code,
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
    ensureFirecrackerTmpDir()
    const { vmIp, vmUser, vmPassword } = this.config
    const tmpFile = join(TMP_DIR, `upload-${randomUUID()}`)
    try {
      const { writeFile: fsWrite } = await import('fs/promises')
      await fsWrite(tmpFile, content, 'utf-8')
      await execFileAsync('sshpass', [
        '-p', vmPassword,
        'scp', '-o', 'StrictHostKeyChecking=no', '-q',
        tmpFile, `${vmUser}@${vmIp}:${path}`,
      ], { timeout: 10_000 })
      await unlink(tmpFile)
    } catch (e) {
      const msg = (e as Error).message
      await unlink(tmpFile).catch(() => {})
      throw new Error(`Firecracker 文件写入失败: ${msg}`)
    }
  }

  async readFile(path: string): Promise<string> {
    const { vmIp, vmUser, vmPassword } = this.config
    const result = await execFileAsync('sshpass', [
      '-p', vmPassword,
      'ssh', '-o', 'StrictHostKeyChecking=no',
      `${vmUser}@${vmIp}`, `cat ${path}`,
    ], { maxBuffer: 10_485_760, timeout: 10_000 })
    return result.stdout || ''
  }

  async listFiles(path?: string): Promise<FileEntry[]> {
    const dir = path || '/root'
    const { vmIp, vmUser, vmPassword } = this.config
    const result = await execFileAsync('sshpass', [
      '-p', vmPassword,
      'ssh', '-o', 'StrictHostKeyChecking=no',
      `${vmUser}@${vmIp}`,
      `find ${dir} -maxdepth 1 -printf '%f\t%s\t%d\n' 2>/dev/null`,
    ], { maxBuffer: 1_048_576, timeout: 10_000 })
    const lines = (result.stdout || '').trim().split('\n').filter(Boolean)
    return lines.map((line) => {
      const [name, sizeStr, typeStr] = line.split('\t')
      return {
        name: name || '',
        path: `${dir}/${name || ''}`,
        isDirectory: typeStr === '1',
        size: parseInt(sizeStr || '0', 10),
      }
    })
  }

  async destroy(): Promise<void> {
    if (this.destroyed) return
    this.destroyed = true

    const { socketPath } = this.config
    try {
      try {
        await firecrackerApiRequest(socketPath, 'PUT', '/actions', {
          action_type: 'SendCtrlAltDel',
        })
        await new Promise((r) => setTimeout(r, 2000))
      } catch {}

      if (this.process && this.process.exitCode === null) {
        this.process.kill('SIGTERM')
        await new Promise((r) => setTimeout(r, 1000))
        if (this.process.exitCode === null) {
          this.process.kill('SIGKILL')
        }
      }
    } catch { /* ignore */ }

    await unlink(socketPath).catch(() => {})
  }
}

// ====================================================
// Firecracker 提供者
// ====================================================

export class FirecrackerSandboxProvider implements SandboxProvider {
  readonly type: SandboxProviderType = 'firecracker'
  isAvailable = false
  private kernelPath = ''
  private rootfsPath = ''
  private vmUser = 'root'
  private vmPassword = 'root'
  private activeVms = new Map<string, FirecrackerSandbox>()

  constructor(opts?: { kernelPath?: string; rootfsPath?: string; vmUser?: string; vmPassword?: string }) {
    if (opts?.kernelPath) this.kernelPath = opts.kernelPath
    if (opts?.rootfsPath) this.rootfsPath = opts.rootfsPath
    if (opts?.vmUser) this.vmUser = opts.vmUser
    if (opts?.vmPassword) this.vmPassword = opts.vmPassword
  }

  async createSandbox(options: SandboxOptions): Promise<Sandbox> {
    try {
      ensureFirecrackerTmpDir()
      const db = (await import('@/lib/db')).db
      const config = await db.sandboxConfig.findUnique({
        where: { agentId: options.agentId },
        select: {
          firecrackerKernelPath: true,
          firecrackerRootfsPath: true,
          firecrackerVmUser: true,
          firecrackerVmPassword: true,
        },
      })

      const kernelPath = config?.firecrackerKernelPath || this.kernelPath || process.env.FIRECRACKER_KERNEL_PATH || '/var/lib/firecracker/vmlinux.bin'
      const rootfsPath = config?.firecrackerRootfsPath || this.rootfsPath || process.env.FIRECRACKER_ROOTFS_PATH || '/var/lib/firecracker/rootfs.ext4'
      const vmUser = config?.firecrackerVmUser || this.vmUser || 'root'
      const rawPassword = config?.firecrackerVmPassword
        ? decryptApiKey(config.firecrackerVmPassword)
        : this.vmPassword || process.env.FIRECRACKER_VM_PASSWORD || 'root'
      const vmId = `t-agent-${options.agentId}-${randomUUID().slice(0, 8)}`

      if (!kernelPath) throw new Error('FIRECRACKER_KERNEL_PATH 未配置')
      if (!rootfsPath) throw new Error('FIRECRACKER_ROOTFS_PATH 未配置')

      const vmConfig: FirecrackerVmConfig = {
        kernelPath,
        rootfsPath,
        socketPath: join(TMP_DIR, `${vmId}.sock`),
        pidPath: join(TMP_DIR, `${vmId}.pid`),
        logPath: join(TMP_DIR, `${vmId}.log`),
        vmUser,
        vmPassword: rawPassword,
        vmIp: '172.16.0.2',
      }

      const sandbox = new FirecrackerSandbox(vmConfig)
      await sandbox.boot()
      this.activeVms.set(sandbox.id, sandbox)
      return sandbox
    } catch (e) {
      throw new Error(`Firecracker 沙箱创建失败: ${(e as Error).message}`)
    }
  }

  async healthCheck(): Promise<boolean> {
    if (this.isAvailable) return true
    try {
      await execFileAsync('firecracker', ['--version'], { timeout: 5000 })
      const kernel = this.kernelPath || process.env.FIRECRACKER_KERNEL_PATH || '/var/lib/firecracker/vmlinux.bin'
      const rootfs = this.rootfsPath || process.env.FIRECRACKER_ROOTFS_PATH || '/var/lib/firecracker/rootfs.ext4'
      if (!existsSync(kernel)) return false
      if (!existsSync(rootfs)) return false
      const detectCmd = process.platform === 'win32' ? 'where' : 'which'
      await execFileAsync(detectCmd, ['sshpass'], { timeout: 3000 })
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

export function initSandboxProviders(opts?: {
  firecrackerKernelPath?: string
  firecrackerRootfsPath?: string
  firecrackerVmUser?: string
  firecrackerVmPassword?: string
  dockerImage?: string
}): void {
  if (initialized) return
  registerSandboxProvider(new FirecrackerSandboxProvider({
    kernelPath: opts?.firecrackerKernelPath,
    rootfsPath: opts?.firecrackerRootfsPath,
    vmUser: opts?.firecrackerVmUser,
    vmPassword: opts?.firecrackerVmPassword,
  }))
  registerSandboxProvider(new DockerSandboxProvider(opts?.dockerImage))
  registerSandboxProvider(new LocalSandboxProvider())
  initRemoteSandboxProvider()
  initialized = true
}

// 延迟初始化：模块首次使用时自动注册
initSandboxProviders()
