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

function execPkg(args: string[], opts: { timeout?: number } = {}): Promise<{ stdout: string; stderr: string; code: number }> {
  const root = getProjectRoot()
  const pkg = getPkgManager()
  const timeout = opts.timeout ?? 300_000
  
  logger.info(`执行包管理命令`, { bin: pkg.bin, args, root })
  
  return new Promise((resolve) => {
    let proc
    try {
      proc = spawn(pkg.bin, args, {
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
      proc = spawn(bin, args, {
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
  // 1. 获取本地 commit
  const localRev = await execGit(['rev-parse', 'HEAD'])
  if (localRev.code !== 0) {
    return {
      hasUpdate: false,
      currentCommit: '',
      remoteCommit: '',
      currentVersion: APP_VERSION,
      remoteVersion: APP_VERSION,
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
      currentVersion: APP_VERSION,
      remoteVersion: APP_VERSION,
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
      currentVersion: APP_VERSION,
      remoteVersion: APP_VERSION,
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
  let remoteVersion = APP_VERSION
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
    currentVersion: APP_VERSION,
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

  try {
    // 步骤 1：更新前检查
    emit({ step: 'check', message: '正在检查工作区状态…', progress: 5 })
    const statusResult = await execGit(['status', '--porcelain'])
    if (statusResult.code !== 0) {
      emit({ step: 'error', message: '检查工作区失败', progress: 0, error: statusResult.stderr, done: true })
      return { success: false, error: statusResult.stderr }
    }
    // 有未提交改动时给出警告但不强制阻止（仅本地未提交文件，git pull 会自动 merge）
    if (statusResult.stdout.trim().length > 0) {
      logger.warn('工作区有未提交改动，将尝试 pull', { changes: statusResult.stdout.trim().slice(0, 200) })
    }

    // 步骤 2：git fetch + reset（避免 git pull 分支分叉问题）
    emit({ step: 'pull', message: '正在拉取远程最新代码…', progress: 20 })
    const fetchResult = await execGit(['fetch', 'origin', 'main'], { timeout: 120_000 })
    if (fetchResult.code !== 0) {
      const err = `git fetch 失败：${fetchResult.stderr || fetchResult.stdout}`
      emit({ step: 'error', message: err, progress: 0, error: err, done: true })
      return { success: false, error: err }
    }
    const resetResult = await execGit(['reset', '--hard', 'origin/main'], { timeout: 30_000 })
    if (resetResult.code !== 0) {
      const err = `git reset 失败：${resetResult.stderr || resetResult.stdout}`
      emit({ step: 'error', message: err, progress: 0, error: err, done: true })
      return { success: false, error: err }
    }
    logger.info('代码同步成功', { stdout: resetResult.stdout.slice(0, 200) })

    // 步骤 2.5：检查是否有数据库变更
    const schemaChanged = await execGit(['diff', '--name-only', 'HEAD~1', 'HEAD', '--', 'prisma/schema.prisma'])
    const hasDbChanges = schemaChanged.code === 0 && schemaChanged.stdout.trim().length > 0
    
    if (hasDbChanges) {
      logger.info('检测到数据库 schema 变更，需要手动执行迁移')
      emit({ 
        step: 'error', 
        message: '检测到数据库变更，请在服务器手动执行更新：\n1. git pull\n2. npm install\n3. npx prisma db push\n4. npm run build\n5. 重启服务', 
        progress: 0, 
        error: 'database_changes',
        done: true 
      })
      return { success: false, error: 'database_changes' }
    }

    // 步骤 3：安装依赖（自动检测 bun > npm）
    emit({ step: 'install', message: '正在安装依赖…', progress: 40 })
    const pkg = getPkgManager()
    const installResult = await execPkg(pkg.installArgs, { timeout: 300_000 })
    if (installResult.code !== 0) {
      const err = `依赖安装失败（${pkg.bin}）：${installResult.stderr.slice(0, 500)}`
      emit({ step: 'error', message: err, progress: 0, error: err, done: true })
      return { success: false, error: err }
    }

    // 步骤 4：构建项目（分步执行，避免复杂脚本兼容性问题）
    // 注意：无数据库变更时跳过迁移步骤，加快更新速度
    emit({ step: 'build', message: '正在构建项目（可能需要几分钟）…', progress: 70 })
    
    // 5.1 prisma generate
    emit({ step: 'build', message: '正在生成 Prisma Client…', progress: 72 })
    const prismaResult = await execCommand('npx', ['prisma', 'generate'], { timeout: 60_000 })
    if (prismaResult.code !== 0) {
      logger.warn('prisma generate 警告', { stderr: prismaResult.stderr.slice(0, 200) })
    }
    
    // 5.2 清理旧构建
    emit({ step: 'build', message: '正在清理旧构建…', progress: 74 })
    await fs.rm(path.join(getProjectRoot(), '.next'), { recursive: true, force: true }).catch(() => {})
    
    // 5.3 next build
    emit({ step: 'build', message: '正在执行 next build…', progress: 76 })
    const buildResult = await execCommand('npx', ['next', 'build', '--webpack'], { timeout: 600_000 })
    if (buildResult.code !== 0) {
      const err = `next build 失败：${buildResult.stderr.slice(0, 500)}`
      emit({ step: 'error', message: err, progress: 0, error: err, done: true })
      return { success: false, error: err }
    }
    
    // 5.4 复制 standalone 文件
    emit({ step: 'build', message: '正在复制构建产物…', progress: 90 })
    const copyScript = "const fs=require('fs');try{fs.cpSync('.next/static','.next/standalone/.next/static',{recursive:true});fs.cpSync('public','.next/standalone/public',{recursive:true})}catch(e){console.log('standalone copy skipped:',e.message)}"
    await execCommand('node', ['-e', copyScript], { timeout: 30_000 })

    // 步骤 6：完成（重启由进程管理器或用户手动执行）
    const newRev = await execGit(['rev-parse', 'HEAD'])
    const newCommit = newRev.stdout.trim().slice(0, 7)

    // 读取新版本号
    let newVersion = APP_VERSION
    try {
      delete require.cache[require.resolve('@/lib/constants')]
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const newConstants = require('@/lib/constants')
      if (newConstants.APP_VERSION) newVersion = newConstants.APP_VERSION
    } catch {}

    emit({ step: 'done', message: `更新完成！新版本 ${newVersion}（commit ${newCommit}）。请重启服务以应用更改。`, progress: 100 })
    return { success: true, newCommit, newVersion }
  } catch (e) {
    const err = `更新异常：${(e as Error).message}`
    emit({ step: 'error', message: err, progress: 0, error: err, done: true })
    return { success: false, error: err }
  } finally {
    // 释放更新锁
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
