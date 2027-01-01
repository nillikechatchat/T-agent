// ====================================================
// 在线更新模块
// 基于 git 远程仓库检查版本并执行更新
// ====================================================

import { spawn } from 'child_process'
import { promises as fs } from 'fs'
import path from 'path'
import { createNamedLogger } from '@/lib/logger'
import { APP_VERSION } from '@/lib/constants'
import { PLATFORM_VERSION } from '@/lib/version'

const logger = createNamedLogger('updater')

// 项目根目录（向上查找 package.json，跳过 standalone 目录的构建产物）
function getProjectRoot(): string {
  let dir = __dirname
  for (let i = 0; i < 20; i++) {
    const pkg = path.join(dir, 'package.json')
    try {
      // 同步检查存在性（spawn 是异步的，这里用 fs.existsSync）
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const fsSync = require('fs')
      if (fsSync.existsSync(pkg)) {
        // standalone 构建产物中的 package.json 没有 build 等脚本，跳过
        const content = fsSync.readFileSync(pkg, 'utf-8')
        const hasBuildScript = /"build"\s*:/.test(content)
        if (hasBuildScript) return dir
      }
    } catch {}
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return process.cwd()
}

/** 在项目根目录执行 git 命令 */
function execGit(args: string[], opts: { timeout?: number } = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  const root = getProjectRoot()
  const timeout = opts.timeout ?? 30_000
  return new Promise((resolve) => {
    const proc = spawn('git', args, {
      cwd: root,
      env: { ...process.env, LANG: 'en_US.UTF-8' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        proc.kill('SIGKILL')
        resolve({ stdout, stderr: `timeout after ${timeout}ms`, code: -1 })
      }
    }, timeout)

    proc.stdout.on('data', (d) => (stdout += d.toString()))
    proc.stderr.on('data', (d) => (stderr += d.toString()))
    proc.on('close', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        resolve({ stdout, stderr, code: code ?? 0 })
      }
    })
    proc.on('error', (err) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        resolve({ stdout, stderr: err.message, code: -1 })
      }
    })
  })
}

/** 检查命令是否可用 */
function isCommandAvailable(bin: string): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { execSync } = require('child_process')
    const isWin = process.platform === 'win32'
    const cmd = isWin ? `where ${bin}` : `which ${bin}`
    execSync(cmd, { stdio: 'ignore', timeout: 5000 })
    return true
  } catch {
    return false
  }
}

/** 在项目根目录执行包管理命令（自动检测 bun > npm） */
function getPkgManager(): { bin: string; installArgs: string[] } {
  // 优先使用 bun（更快），回退到 npm
  if (isCommandAvailable('bun')) {
    return { bin: 'bun', installArgs: ['install'] }
  }
  // bun 不可用，回退到 npm
  logger.warn('bun 不可用，回退到 npm')
  return { bin: 'npm', installArgs: ['install'] }
}

function resolvePlatformCommand(bin: string): string {
  if (process.platform !== 'win32') return bin
  if (bin === 'npm' || bin === 'npx') return `${bin}.cmd`
  return bin
}

function execPkg(args: string[], opts: { timeout?: number } = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  const root = getProjectRoot()
  const pkg = getPkgManager()
  const timeout = opts.timeout ?? 300_000
  
  logger.info(`执行包管理命令`, { bin: pkg.bin, args, root })
  
  return new Promise((resolve) => {
    let proc
    try {
      proc = spawn(resolvePlatformCommand(pkg.bin), args, {
        cwd: root,
        env: { ...process.env, FORCE_COLOR: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      // spawn 同步抛出错误（如 ENOENT）
      const errMsg = (err as Error).message
      logger.error('spawn 同步错误', { bin: pkg.bin, error: errMsg })
      resolve({ stdout: '', stderr: `无法执行 ${pkg.bin}：${errMsg}`, code: -1 })
      return
    }
    
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        proc.kill('SIGKILL')
        resolve({ stdout, stderr: `timeout after ${timeout}ms`, code: -1 })
      }
    }, timeout)

    proc.stdout.on('data', (d) => (stdout += d.toString()))
    proc.stderr.on('data', (d) => (stderr += d.toString()))
    proc.on('close', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        resolve({ stdout, stderr, code: code ?? 0 })
      }
    })
    proc.on('error', (err) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        const errMsg = err.message
        // ENOENT 错误：命令不存在
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          logger.error('命令不存在', { bin: pkg.bin, error: errMsg })
          resolve({ stdout: '', stderr: `命令 ${pkg.bin} 不存在，请安装后重试`, code: -1 })
        } else {
          resolve({ stdout, stderr: errMsg, code: -1 })
        }
      }
    })
  })
}

/** 执行指定命令（通用版本，不依赖 getPkgManager） */
function execCommand(bin: string, args: string[], opts: { timeout?: number } = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  const root = getProjectRoot()
  const timeout = opts.timeout ?? 300_000
  
  logger.info(`执行命令`, { bin, args, root })
  
  return new Promise((resolve) => {
    let proc
    try {
      proc = spawn(resolvePlatformCommand(bin), args, {
        cwd: root,
        env: { ...process.env, FORCE_COLOR: '0' },
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    } catch (err) {
      const errMsg = (err as Error).message
      logger.error('spawn 同步错误', { bin, error: errMsg })
      resolve({ stdout: '', stderr: `无法执行 ${bin}：${errMsg}`, code: -1 })
      return
    }
    
    let stdout = ''
    let stderr = ''
    let settled = false
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        proc.kill('SIGKILL')
        resolve({ stdout, stderr: `timeout after ${timeout}ms`, code: -1 })
      }
    }, timeout)

    proc.stdout.on('data', (d) => (stdout += d.toString()))
    proc.stderr.on('data', (d) => (stderr += d.toString()))
    proc.on('close', (code) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        resolve({ stdout, stderr, code: code ?? 0 })
      }
    })
    proc.on('error', (err) => {
      if (!settled) {
        settled = true
        clearTimeout(timer)
        const errMsg = err.message
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          logger.error('命令不存在', { bin, error: errMsg })
          resolve({ stdout: '', stderr: `命令 ${bin} 不存在，请安装后重试`, code: -1 })
        } else {
          resolve({ stdout, stderr: errMsg, code: -1 })
        }
      }
    })
  })
}

export interface UpdateStatus {
  /** 是否有可用更新 */
  hasUpdate: boolean
  /** 当前本地 commit（短 hash） */
  currentCommit: string
  /** 远程最新 commit（短 hash） */
  remoteCommit: string
  /** 当前本地版本号 */
  currentVersion: string
  /** 远程版本号（解析自远程 package.json） */
  remoteVersion: string
  /** 落后提交数 */
  behindCount: number
  /** 领先提交数（本地多于远程，通常是本地有未推送提交） */
  aheadCount: number
  /** 最近提交摘要 */
  recentCommits: Array<{ hash: string; message: string; date: string }>
  /** 错误信息 */
  error?: string
}

// 更新锁：防止并发更新
const globalForUpdater = globalThis as unknown as {
  __tagentUpdateInProgress?: boolean
}

/**
 * 重置更新状态（允许重试）
 */
export function resetUpdateState(): void {
  globalForUpdater.__tagentUpdateInProgress = false
  logger.info('更新状态已重置')
}

/**
 * 检查更新：对比本地与远程 main 分支
 * 流程：git fetch → 对比 commit hash + 版本号
 */
export async function checkUpdate(): Promise<UpdateStatus> {
  const localVersion = await readWorkspaceVersion(getProjectRoot())
  // 1. 获取本地 commit
  const localRev = await execGit(['rev-parse', 'HEAD'])
  if (localRev.code !== 0) {
    return {
      hasUpdate: false,
      currentCommit: '',
      remoteCommit: '',
      currentVersion: localVersion,
      remoteVersion: localVersion,
      behindCount: 0,
      aheadCount: 0,
      recentCommits: [],
      error: `获取本地 commit 失败：${localRev.stderr}`,
    }
  }
  const currentCommit = localRev.stdout.trim().slice(0, 7)

  // 2. fetch 远程（不修改工作区）
  const fetchResult = await execGit(['fetch', 'origin', 'main'], { timeout: 60_000 })
  if (fetchResult.code !== 0) {
    return {
      hasUpdate: false,
      currentCommit,
      remoteCommit: '',
      currentVersion: localVersion,
      remoteVersion: localVersion,
      behindCount: 0,
      aheadCount: 0,
      recentCommits: [],
      error: `fetch 远程失败：${fetchResult.stderr || fetchResult.stdout}`,
    }
  }

  // 3. 获取远程 commit
  const remoteRev = await execGit(['rev-parse', 'origin/main'])
  const remoteCommit = remoteRev.stdout.trim().slice(0, 7)
  if (remoteRev.code !== 0 || !remoteCommit) {
    return {
      hasUpdate: false,
      currentCommit,
      remoteCommit: '',
      currentVersion: localVersion,
      remoteVersion: localVersion,
      behindCount: 0,
      aheadCount: 0,
      recentCommits: [],
      error: `获取远程 commit 失败：${remoteRev.stderr}`,
    }
  }

  // 4. 计算领先/落后
  const countResult = await execGit(['rev-list', '--left-right', '--count', `HEAD...origin/main`])
  let aheadCount = 0
  let behindCount = 0
  if (countResult.code === 0) {
    const parts = countResult.stdout.trim().split(/\s+/)
    aheadCount = parseInt(parts[0], 10) || 0
    behindCount = parseInt(parts[1], 10) || 0
  }

  // 5. 获取远程版本号（解析远程 package.json）
  let remoteVersion = localVersion
  const remotePkgResult = await execGit(['show', 'origin/main:package.json'])
  if (remotePkgResult.code === 0) {
    try {
      const pkg = JSON.parse(remotePkgResult.stdout)
      if (pkg.version) remoteVersion = pkg.version
    } catch {}
  }

  // 6. 获取最近 5 条提交（用于展示更新内容）
  const logResult = await execGit(['log', '--pretty=format:%h|%s|%ci', '-5', `HEAD..origin/main`])
  const recentCommits: Array<{ hash: string; message: string; date: string }> = []
  if (logResult.code === 0) {
    for (const line of logResult.stdout.trim().split('\n')) {
      if (!line.trim()) continue
      const [hash, message, date] = line.split('|')
      if (hash && message) {
        recentCommits.push({ hash, message, date: date || '' })
      }
    }
  }

  return {
    hasUpdate: behindCount > 0,
    currentCommit,
    remoteCommit,
    currentVersion: localVersion,
    remoteVersion,
    behindCount,
    aheadCount,
    recentCommits,
  }
}

export interface UpdateProgress {
  /** 当前步骤 */
  step: 'check' | 'pull' | 'install' | 'build' | 'migrate' | 'restart' | 'done' | 'error'
  /** 步骤描述 */
  message: string
  /** 进度百分比 0-100 */
  progress: number
  /** 是否完成 */
  done: boolean
  /** 错误信息 */
  error?: string
}

export interface StagedReleaseHealthInput {
  url: string
  attempts: number
  intervalMs: number
  requestTimeoutMs: number
  fetchImpl?: typeof fetch
  sleepImpl?: (ms: number) => Promise<void>
}

export interface StagedReleaseHealthResult {
  ok: boolean
  reasonCode: 'healthy' | 'unhealthy_status' | 'request_failed' | 'timeout'
  attempts: number
  status?: number
  error?: string
}

const STAGED_RELEASE_HEALTH_ATTEMPTS = 24
const STAGED_RELEASE_HEALTH_INTERVAL_MS = 750
const STAGED_RELEASE_HEALTH_REQUEST_TIMEOUT_MS = 4_000

/**
 * 反复探测暂存构建的健康端点，直到返回 2xx 或耗尽尝试次数。
 * 探测只验证“新构建能否启动并响应路由”，失败时调用方应回滚构建。
 */
export async function probeStagedReleaseHealth(
  input: StagedReleaseHealthInput
): Promise<StagedReleaseHealthResult> {
  const fetchImpl = input.fetchImpl ?? fetch
  const sleepImpl = input.sleepImpl ?? ((ms: number) => new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  }))
  const attempts = Math.max(1, Math.floor(input.attempts))
  let lastStatus: number | undefined
  let lastError = ''
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), Math.max(1, input.requestTimeoutMs))
    try {
      const response = await fetchImpl(input.url, {
        signal: controller.signal,
        cache: 'no-store',
        headers: { accept: 'application/json' },
      })
      lastStatus = response.status
      if (response.ok) {
        return { ok: true, reasonCode: 'healthy', attempts: attempt, status: response.status }
      }
    } catch (error) {
      lastError = (error as Error).message || 'request failed'
    } finally {
      clearTimeout(timer)
    }
    if (attempt < attempts) await sleepImpl(Math.max(0, input.intervalMs))
  }
  if (lastStatus !== undefined) {
    return {
      ok: false,
      reasonCode: 'unhealthy_status',
      attempts,
      status: lastStatus,
      error: `health endpoint returned HTTP ${lastStatus}`,
    }
  }
  return {
    ok: false,
    reasonCode: lastError ? 'request_failed' : 'timeout',
    attempts,
    error: lastError || 'health probe timed out',
  }
}

export interface StagedReleaseBootResult extends Omit<StagedReleaseHealthResult, 'reasonCode'> {
  reasonCode:
    | StagedReleaseHealthResult['reasonCode']
    | 'missing_standalone_server'
    | 'disabled_by_env'
  detail: string
}

async function stopStagedServer(pid: number | undefined): Promise<void> {
  if (!pid) return
  await new Promise<void>((resolve) => {
    const kill = process.platform === 'win32'
      ? spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
      : spawn('kill', ['-TERM', String(pid)], { stdio: 'ignore' })
    const timer = setTimeout(resolve, 5_000)
    kill.on('close', () => { clearTimeout(timer); resolve() })
    kill.on('error', () => { clearTimeout(timer); resolve() })
  })
}

/**
 * 在独立端口启动 `.next/standalone/server.js`，探测健康端点后关闭进程。
 * 用于在宣称“升级暂存成功、等待重启”之前验证新构建真的可以运行。
 */
export async function verifyStagedReleaseBoot(root: string): Promise<StagedReleaseBootResult> {
  if (process.env.TAGENT_UPDATE_HEALTHCHECK === '0') {
    return {
      ok: true,
      reasonCode: 'disabled_by_env',
      attempts: 0,
      detail: 'disabled_by_env',
    }
  }
  const serverPath = path.join(root, '.next', 'standalone', 'server.js')
  try {
    await fs.access(serverPath)
  } catch {
    return {
      ok: false,
      reasonCode: 'missing_standalone_server',
      attempts: 0,
      detail: `standalone server missing: ${serverPath}`,
    }
  }
  const port = 20_000 + Math.floor(Math.random() * 20_000)
  let output = ''
  let child: ReturnType<typeof spawn> | null = null
  try {
    child = spawn(process.execPath, [serverPath], {
      cwd: root,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(port),
        HOSTNAME: '127.0.0.1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const collect = (chunk: Buffer) => {
      output = `${output}${chunk.toString()}`.slice(-4_000)
    }
    child.stdout?.on('data', collect)
    child.stderr?.on('data', collect)
    const probe = await probeStagedReleaseHealth({
      url: `http://127.0.0.1:${port}/api/health/boot`,
      attempts: STAGED_RELEASE_HEALTH_ATTEMPTS,
      intervalMs: STAGED_RELEASE_HEALTH_INTERVAL_MS,
      requestTimeoutMs: STAGED_RELEASE_HEALTH_REQUEST_TIMEOUT_MS,
    })
    const healthProbe = probe.ok
      ? await probeStagedReleaseHealth({
          url: `http://127.0.0.1:${port}/api/health`,
          attempts: 1,
          intervalMs: 0,
          requestTimeoutMs: STAGED_RELEASE_HEALTH_REQUEST_TIMEOUT_MS,
        }).catch(() => null)
      : null
    const healthNote = healthProbe
      ? (healthProbe.ok
          ? `dependency health HTTP ${healthProbe.status ?? '-'}`
          : `dependency health ${healthProbe.reasonCode}${healthProbe.status ? ` HTTP ${healthProbe.status}` : ''}`)
      : ''
    const detail = probe.ok
      ? `staged build responded on port ${port} after ${probe.attempts} probe(s)${healthNote ? `; ${healthNote}` : ''}`
      : `${probe.error || 'health probe failed'}${output ? ` | server output: ${output.slice(-1_000)}` : ''}`
    return { ...probe, detail }
  } catch (error) {
    return {
      ok: false,
      reasonCode: 'request_failed',
      attempts: 0,
      detail: `无法启动暂存构建：${(error as Error).message}`,
    }
  } finally {
    await stopStagedServer(child?.pid)
  }
}

export type UpdatePreflightCode =
  | 'allowed'
  | 'up_to_date'
  | 'branch_mismatch'
  | 'dirty_worktree'
  | 'diverged_history'
  | 'database_changes'

export interface UpdatePreflightInput {
  branch: string
  dirtyPaths: string[]
  aheadCount: number
  behindCount: number
  schemaChanged: boolean
}

export interface UpdatePreflightDecision {
  allowed: boolean
  code: UpdatePreflightCode
  message: string
}

export function evaluateUpdatePreflight(input: UpdatePreflightInput): UpdatePreflightDecision {
  if (input.branch !== 'main') {
    return {
      allowed: false,
      code: 'branch_mismatch',
      message: `当前分支为 ${input.branch || 'detached HEAD'}，在线升级仅允许在 main 分支执行`,
    }
  }
  if (input.dirtyPaths.length > 0) {
    return {
      allowed: false,
      code: 'dirty_worktree',
      message: `工作区存在 ${input.dirtyPaths.length} 个未提交变更，已拒绝在线升级以避免覆盖本地工作`,
    }
  }
  if (input.behindCount === 0) {
    return {
      allowed: false,
      code: 'up_to_date',
      message: input.aheadCount > 0
        ? `本地领先远程 ${input.aheadCount} 个提交，没有可拉取的更新`
        : '当前已是最新版本',
    }
  }
  if (input.aheadCount > 0) {
    return {
      allowed: false,
      code: 'diverged_history',
      message: `本地与远程已分叉（领先 ${input.aheadCount}、落后 ${input.behindCount}），请先人工合并`,
    }
  }
  if (input.schemaChanged) {
    return {
      allowed: false,
      code: 'database_changes',
      message: '目标版本包含 Prisma schema 变更，已拒绝无人值守升级；请备份数据库后按发布说明迁移',
    }
  }
  return {
    allowed: true,
    code: 'allowed',
    message: `准备更新 ${input.behindCount} 个提交`,
  }
}

async function backupBuildDirectory(root: string): Promise<string | null> {
  const buildDir = path.join(root, '.next')
  const backupDir = path.join(root, `.next.update-backup-${Date.now()}`)
  try {
    await fs.cp(buildDir, backupDir, { recursive: true })
    return backupDir
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

async function restoreBuildDirectory(root: string, backupDir: string | null): Promise<void> {
  const buildDir = path.join(root, '.next')
  await fs.rm(buildDir, { recursive: true, force: true }).catch(() => {})
  if (!backupDir) return
  try {
    await fs.rename(backupDir, buildDir)
  } catch {
    await fs.cp(backupDir, buildDir, { recursive: true })
    await fs.rm(backupDir, { recursive: true, force: true }).catch(() => {})
  }
}

async function readWorkspaceVersion(root: string): Promise<string> {
  try {
    const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')) as { version?: unknown }
    return typeof pkg.version === 'string' ? pkg.version : APP_VERSION
  } catch {
    return APP_VERSION
  }
}

/**
 * 执行更新：pull → install → build → migrate → 提示重启
 * 通过回调推送进度，便于 SSE 推送
 */
export async function performUpdate(
  onProgress?: (p: UpdateProgress) => void
): Promise<{ success: boolean; error?: string; newCommit?: string; newVersion?: string }> {
  // 检查是否有更新正在进行
  if (globalForUpdater.__tagentUpdateInProgress) {
    const err = '更新正在进行中，请等待完成或刷新页面后重试'
    return { success: false, error: err }
  }

  // 设置更新锁
  globalForUpdater.__tagentUpdateInProgress = true

  const emit = (p: Partial<UpdateProgress> & { step: UpdateProgress['step']; message: string; progress: number }) => {
    onProgress?.({
      step: p.step,
      message: p.message,
      progress: p.progress,
      done: p.step === 'done',
      error: p.error,
    })
  }

  const root = getProjectRoot()
  let previousCommit = ''
  let buildBackup: string | null = null
  let buildTouched = false
  let committed = false
  try {
    emit({ step: 'check', message: '正在检查工作区与分支状态…', progress: 5 })
    const statusResult = await execGit(['status', '--porcelain'])
    if (statusResult.code !== 0) throw new Error(`检查工作区失败：${statusResult.stderr}`)
    const branchResult = await execGit(['rev-parse', '--abbrev-ref', 'HEAD'])
    if (branchResult.code !== 0) throw new Error(`读取当前分支失败：${branchResult.stderr}`)

    emit({ step: 'pull', message: '正在获取远程版本信息…', progress: 12 })
    const fetchResult = await execGit(['fetch', 'origin', 'main'], { timeout: 120_000 })
    if (fetchResult.code !== 0) throw new Error(`git fetch 失败：${fetchResult.stderr || fetchResult.stdout}`)
    const countResult = await execGit(['rev-list', '--left-right', '--count', 'HEAD...origin/main'])
    if (countResult.code !== 0) throw new Error(`比较本地与远程提交失败：${countResult.stderr}`)
    const [aheadCount, behindCount] = countResult.stdout.trim().split(/\s+/).map((value) => Number(value) || 0)
    const schemaResult = await execGit([
      'diff', '--name-only', 'HEAD', 'origin/main', '--',
      'prisma/schema.prisma', 'prisma/schema.postgresql.prisma', 'prisma/migrations',
    ])
    if (schemaResult.code !== 0) throw new Error(`检查数据库变更失败：${schemaResult.stderr}`)
    const dirtyPaths = statusResult.stdout.split('\n').map((line) => line.trim()).filter(Boolean)
    const preflight = evaluateUpdatePreflight({
      branch: branchResult.stdout.trim(),
      dirtyPaths,
      aheadCount,
      behindCount,
      schemaChanged: schemaResult.stdout.trim().length > 0,
    })
    if (!preflight.allowed) {
      if (preflight.code === 'up_to_date') {
        const currentCommit = (await execGit(['rev-parse', '--short', 'HEAD'])).stdout.trim()
        const currentVersion = await readWorkspaceVersion(root)
        emit({ step: 'done', message: preflight.message, progress: 100 })
        return { success: true, newCommit: currentCommit, newVersion: currentVersion }
      }
      throw new Error(`${preflight.code}: ${preflight.message}`)
    }

    previousCommit = (await execGit(['rev-parse', 'HEAD'])).stdout.trim()
    emit({ step: 'check', message: '正在备份当前构建产物…', progress: 16 })
    buildBackup = await backupBuildDirectory(root)

    emit({ step: 'pull', message: '正在同步远程最新代码…', progress: 20 })
    const mergeResult = await execGit(['merge', '--ff-only', 'origin/main'], { timeout: 30_000 })
    if (mergeResult.code !== 0) throw new Error(`git merge --ff-only 失败：${mergeResult.stderr || mergeResult.stdout}`)
    logger.info('代码同步成功', { stdout: mergeResult.stdout.slice(0, 200) })

    emit({ step: 'install', message: '正在安装依赖…', progress: 40 })
    const pkg = getPkgManager()
    const installResult = await execPkg(pkg.installArgs, { timeout: 300_000 })
    if (installResult.code !== 0) {
      throw new Error(`依赖安装失败（${pkg.bin}）：${installResult.stderr.slice(0, 500)}`)
    }

    emit({ step: 'build', message: '正在生成 Prisma Client…', progress: 72 })
    const prismaResult = await execCommand('npx', ['prisma', 'generate'], { timeout: 60_000 })
    if (prismaResult.code !== 0) {
      throw new Error(`prisma generate 失败：${prismaResult.stderr.slice(0, 500)}`)
    }

    emit({ step: 'build', message: '正在构建新版本…', progress: 76 })
    buildTouched = true
    await fs.rm(path.join(root, '.next'), { recursive: true, force: true }).catch(() => {})
    const buildResult = await execCommand('npx', ['next', 'build', '--webpack'], { timeout: 600_000 })
    if (buildResult.code !== 0) {
      throw new Error(`next build 失败：${buildResult.stderr.slice(0, 500)}`)
    }

    emit({ step: 'build', message: '正在整理 standalone 产物…', progress: 90 })
    const copyScript = "const fs=require('fs');try{fs.cpSync('.next/static','.next/standalone/.next/static',{recursive:true});fs.cpSync('public','.next/standalone/public',{recursive:true})}catch(e){console.log('standalone copy skipped:',e.message)}"
    const copyResult = await execCommand('node', ['-e', copyScript], { timeout: 30_000 })
    if (copyResult.code !== 0) throw new Error(`复制 standalone 产物失败：${copyResult.stderr.slice(0, 500)}`)

    emit({ step: 'restart', message: '正在校验暂存构建可启动…', progress: 94 })
    const boot = await verifyStagedReleaseBoot(root)
    if (!boot.ok) {
      throw new Error(`暂存构建启动校验失败（${boot.reasonCode}）：${boot.detail}`)
    }
    emit({
      step: 'restart',
      message: boot.reasonCode === 'disabled_by_env'
        ? '已跳过暂存构建启动校验（TAGENT_UPDATE_HEALTHCHECK=0）'
        : `暂存构建启动校验通过（HTTP ${boot.status ?? '-'}，探测 ${boot.attempts} 次）`,
      progress: 97,
    })

    const newCommit = (await execGit(['rev-parse', '--short', 'HEAD'])).stdout.trim()
    const newVersion = await readWorkspaceVersion(root)
    committed = true
    if (buildBackup) await fs.rm(buildBackup, { recursive: true, force: true }).catch(() => {})
    emit({ step: 'done', message: `新版本 ${newVersion}（commit ${newCommit}）已完成构建并通过启动校验。请重启服务以切换到新版本。`, progress: 100 })
    return { success: true, newCommit, newVersion }
  } catch (e) {
    const err = `更新异常：${(e as Error).message}`
    if (!committed) {
      if (previousCommit) {
        const rollback = await execGit(['reset', '--hard', previousCommit], { timeout: 30_000 })
        if (rollback.code !== 0) logger.error('更新失败后回滚代码失败', { stderr: rollback.stderr })
      }
      if (buildTouched) {
        await restoreBuildDirectory(root, buildBackup).catch((rollbackError) => {
          logger.error('更新失败后恢复旧构建失败', { error: (rollbackError as Error).message })
        })
      } else if (buildBackup) {
        await fs.rm(buildBackup, { recursive: true, force: true }).catch(() => {})
      }
    }
    emit({ step: 'error', message: err, progress: 0, error: err, done: true })
    return { success: false, error: err }
  } finally {
    globalForUpdater.__tagentUpdateInProgress = false
  }
}

/**
 * 获取当前版本信息（用于前端展示）
 */
export async function getVersionInfo(): Promise<{
  version: string
  platformVersion: string
  commit: string
  branch: string
  buildDate: string
}> {
  const revResult = await execGit(['rev-parse', '--short', 'HEAD'])
  const branchResult = await execGit(['rev-parse', '--abbrev-ref', 'HEAD'])
  const dateResult = await execGit(['log', '-1', '--format=%ci', 'HEAD'])

  return {
    version: APP_VERSION,
    platformVersion: PLATFORM_VERSION,
    commit: revResult.stdout.trim(),
    branch: branchResult.stdout.trim(),
    buildDate: dateResult.stdout.trim(),
  }
}
