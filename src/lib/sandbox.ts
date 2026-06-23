// ====================================================
// WASM 工具沙箱接口
// 为 Agent 工具执行提供安全隔离环境
//
// 设计目标：
// 1. 工具代码在 WASM 沙箱中执行，无法访问主进程资源
// 2. 限制 CPU/内存/执行时间
// 3. 限制文件系统和网络访问
// 4. 通过 capability 系统控制权限
//
// 实现状态：
// - 接口定义完成
// - 当前使用子进程隔离作为过渡方案
// - 未来集成 Wasmtime/wasmer 进行真 WASM 沙箱
// ====================================================

import { execFile } from 'child_process'
import { promisify } from 'util'
import { createNamedLogger } from '@/lib/logger'

const execFileAsync = promisify(execFile)
const logger = createNamedLogger('sandbox')

// 沙箱配置
export interface SandboxConfig {
  // 资源限制
  maxMemoryMB: number       // 最大内存（MB）
  maxCpuMs: number          // 最大 CPU 时间（毫秒）
  maxExecutionMs: number    // 最大执行时间（毫秒）
  maxFileSize: number       // 最大文件大小（字节）
  // 权限
  allowNetwork: boolean     // 允许网络访问
  allowFilesystem: boolean  // 允许文件系统访问
  allowedPaths: string[]    // 允许访问的路径
  // 环境变量
  envVars: Record<string, string>
}

// 默认沙箱配置（保守策略）
export const DEFAULT_SANDBOX_CONFIG: SandboxConfig = {
  maxMemoryMB: 128,
  maxCpuMs: 5000,
  maxExecutionMs: 10000,
  maxFileSize: 10 * 1024 * 1024, // 10MB
  allowNetwork: false,
  allowFilesystem: false,
  allowedPaths: [],
  envVars: {},
}

// 沙箱执行结果
export interface SandboxResult {
  success: boolean
  stdout: string
  stderr: string
  exitCode: number | null
  durationMs: number
  timedOut: boolean
  error?: string
}

// ====================================================
// 子进程沙箱（过渡方案）
// 使用 execFile + 超时 + 环境隔离
// ====================================================

export async function executeInSandbox(
  command: string,
  args: string[],
  config: Partial<SandboxConfig> = {}
): Promise<SandboxResult> {
  const fullConfig = { ...DEFAULT_SANDBOX_CONFIG, ...config }
  const start = Date.now()

  // 构建安全环境变量（过滤敏感信息）
  const safeEnv: Record<string, string> = {
    PATH: process.env.PATH || '',
    HOME: process.env.HOME || '',
    USER: process.env.USER || '',
    ...fullConfig.envVars,
  }

  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      timeout: fullConfig.maxExecutionMs,
      maxBuffer: fullConfig.maxFileSize,
      env: safeEnv,
      // 不使用 shell，避免命令注入
      shell: false,
    })

    return {
      success: true,
      stdout: stdout.toString(),
      stderr: stderr.toString(),
      exitCode: 0,
      durationMs: Date.now() - start,
      timedOut: false,
    }
  } catch (e) {
    const err = e as NodeJS.ErrnoException & { stdout?: string; stderr?: string; code?: number; signal?: string }
    const timedOut = err.signal === 'SIGTERM' || err.message?.includes('TIMEDOUT')

    return {
      success: false,
      stdout: err.stdout?.toString() || '',
      stderr: err.stderr?.toString() || '',
      exitCode: typeof err.code === 'number' ? err.code : null,
      durationMs: Date.now() - start,
      timedOut,
      error: err.message,
    }
  }
}

// ====================================================
// WASM 沙箱接口（未来实现）
// ====================================================

export interface WasmModule {
  id: string
  name: string
  // WASM 二进制或 URL
  source: Uint8Array | string
  // 导入的函数
  imports?: Record<string, Record<string, unknown>>
  // 导出的函数
  exports?: string[]
}

// 加载 WASM 模块（接口预留）
export async function loadWasmModule(_module: WasmModule): Promise<{
  instantiate: () => Promise<unknown>
}> {
  // TODO: 集成 Wasmtime/wasmer
  logger.warn('WASM 沙箱尚未实现，使用子进程沙箱替代')
  throw new Error('WASM 沙箱尚未实现，请使用 executeInSandbox 替代')
}

// ====================================================
// 工具权限系统
// ====================================================

export type ToolCapability =
  | 'network:fetch'      // 网络请求
  | 'network:listen'     // 网络监听
  | 'fs:read'            // 文件读取
  | 'fs:write'           // 文件写入
  | 'fs:delete'          // 文件删除
  | 'process:spawn'      // 子进程
  | 'env:read'           // 环境变量读取
  | 'env:write'          // 环境变量写入
  | 'clipboard:read'     // 剪贴板读取
  | 'clipboard:write'    // 剪贴板写入

// 工具权限配置
export interface ToolPermissions {
  toolName: string
  capabilities: ToolCapability[]
  // 资源限制
  limits?: Partial<SandboxConfig>
}

// 权限检查
export function hasPermission(
  permissions: ToolPermissions,
  required: ToolCapability
): boolean {
  return permissions.capabilities.includes(required)
}

// 默认工具权限表
export const DEFAULT_TOOL_PERMISSIONS: Record<string, ToolPermissions> = {
  'web_fetch': {
    toolName: 'web_fetch',
    capabilities: ['network:fetch'],
    limits: { allowNetwork: true, maxExecutionMs: 30000 },
  },
  'file_read': {
    toolName: 'file_read',
    capabilities: ['fs:read'],
    limits: { allowFilesystem: true, allowedPaths: ['./workspace'] },
  },
  'file_write': {
    toolName: 'file_write',
    capabilities: ['fs:write'],
    limits: { allowFilesystem: true, allowedPaths: ['./workspace'] },
  },
  'code_execute': {
    toolName: 'code_execute',
    capabilities: ['process:spawn'],
    limits: { maxExecutionMs: 15000, maxMemoryMB: 256 },
  },
}
