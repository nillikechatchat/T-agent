// ====================================================
// 平台数据备份与恢复
//
// 覆盖三类数据：
//   1. 数据库（SQLite 文件 / PostgreSQL 逻辑导出）
//   2. 智能体工作空间（workspaces/{agentId}）
//   3. 上传文件（upload/）
//
// 设计约束：
//   - 备份与恢复仅限管理员
//   - 备份文件写入 data/backups/（已在 .gitignore 中，不会被提交）
//   - 恢复为「高危操作」：恢复前自动生成一份当前状态快照，便于回退
//   - 归档格式为 tar.gz（Node 内置 zlib + 自实现的 ustar 打包，不引入新依赖）
// ====================================================

import { promises as fs } from 'fs'
import path from 'path'
import zlib from 'zlib'
import { DB_PROVIDER } from '@/lib/db'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('backup')

/** 数据根目录：默认项目根；测试可通过 TAGENT_DATA_ROOT 指向临时目录 */
function dataRoot(): string {
  return path.resolve(process.env.TAGENT_DATA_ROOT || process.cwd())
}

export function backupRoot(): string {
  return path.resolve(dataRoot(), 'data', 'backups')
}

/** 备份清单（写入归档内的 manifest.json） */
export interface BackupManifest {
  version: 1
  createdAt: string
  platformVersion: string
  database: {
    provider: 'sqlite' | 'postgresql'
    fileName: string
  }
  /** 归档内包含的目录（相对归档根） */
  directories: string[]
  /** 归档内文件条目数 */
  fileCount: number
  /** 备份字节数（未压缩） */
  totalBytes: number
  /** 因路径超出 ustar 上限而跳过的文件 */
  skipped?: string[]
}

export interface BackupInfo {
  name: string
  size: number
  createdAt: string
  manifest: BackupManifest | null
}

// ====================================================
// 路径工具
// ====================================================

/** 校验备份文件名，杜绝路径穿越 */
export function isValidBackupName(name: string): boolean {
  return /^backup-[0-9]{8}-[0-9]{6}-[a-f0-9]{8}\.tar\.gz$/.test(name)
}

export function backupPath(name: string): string {
  if (!isValidBackupName(name)) {
    throw new Error('非法的备份文件名')
  }
  return path.join(backupRoot(), name)
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.access(target)
    return true
  } catch {
    return false
  }
}

/** 递归收集目录下的文件（返回相对路径与绝对路径） */
async function collectFiles(
  root: string,
  relative = ''
): Promise<Array<{ relative: string; absolute: string; size: number }>> {
  const dir = relative ? path.join(root, relative) : root
  let entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>
  try {
    entries = await fs.readdir(dir, { withFileTypes: true }) as unknown as typeof entries
  } catch {
    return []
  }

  const files: Array<{ relative: string; absolute: string; size: number }> = []
  for (const entry of entries) {
    const rel = relative ? path.posix.join(relative, entry.name) : entry.name
    const abs = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...(await collectFiles(root, rel)))
    } else if (entry.isFile()) {
      const stat = await fs.stat(abs)
      files.push({ relative: rel, absolute: abs, size: stat.size })
    }
  }
  return files
}

// ====================================================
// 极简 tar（ustar）打包 / 解包
// 仅支持普通文件与目录，足够承载备份场景，避免引入第三方依赖。
// ====================================================

const BLOCK_SIZE = 512

function writeString(buffer: Buffer, value: string, offset: number, length: number): void {
  buffer.write(value.slice(0, length - 1), offset, length - 1, 'utf8')
}

function writeOctal(buffer: Buffer, value: number, offset: number, length: number): void {
  const text = value.toString(8).padStart(length - 1, '0')
  buffer.write(text, offset, length - 1, 'ascii')
  buffer[offset + length - 1] = 0
}

/** ustar 头部可表达的最大路径长度：name(100) + prefix(155) + 分隔符 */
const MAX_TAR_PATH = 255

/** 拆分路径为 ustar 的 name / prefix 两段；超长则抛错（调用方需在备份前拦截） */
function splitTarPath(fullPath: string): { name: string; prefix: string } {
  if (Buffer.byteLength(fullPath, 'utf8') > MAX_TAR_PATH) {
    throw new Error(`归档路径过长（上限 ${MAX_TAR_PATH} 字节）：${fullPath.slice(0, 80)}…`)
  }
  if (Buffer.byteLength(fullPath, 'utf8') <= 100) {
    return { name: fullPath, prefix: '' }
  }
  // 从后往前找切分点：name ≤ 100 字节、prefix ≤ 155 字节
  // （从后往前可让 name 尽量短，把长度留给 prefix，从而覆盖更多层级）
  let splitAt = -1
  for (let i = fullPath.length - 1; i > 0; i--) {
    if (fullPath[i] !== '/') continue
    const name = fullPath.slice(i + 1)
    const prefix = fullPath.slice(0, i)
    if (Buffer.byteLength(name, 'utf8') <= 100 && Buffer.byteLength(prefix, 'utf8') <= 155) {
      splitAt = i
      break
    }
  }
  if (splitAt < 0) {
    throw new Error(`无法切分过长的归档路径：${fullPath.slice(0, 80)}…`)
  }
  return { name: fullPath.slice(splitAt + 1), prefix: fullPath.slice(0, splitAt) }
}

function createHeader(name: string, size: number, mtime: number, type: '0' | '5'): Buffer {
  const header = Buffer.alloc(BLOCK_SIZE)
  const { name: shortName, prefix } = splitTarPath(name)
  writeString(header, shortName, 0, 100)
  if (prefix) writeString(header, prefix, 345, 155)
  writeOctal(header, type === '5' ? 0o755 : 0o644, 100, 8) // mode
  writeOctal(header, 0, 108, 8) // uid
  writeOctal(header, 0, 116, 8) // gid
  writeOctal(header, size, 124, 12)
  writeOctal(header, mtime, 136, 12)
  header.fill(0x20, 148, 156) // checksum 占位（8 个空格）
  header.write(type, 156, 1, 'ascii')
  header.write('ustar\0', 257, 6, 'ascii')
  header.write('00', 263, 2, 'ascii')

  let checksum = 0
  for (const byte of header) checksum += byte
  header.write(`${checksum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'ascii')
  return header
}

interface TarEntry {
  /** 归档内路径（使用 / 分隔） */
  name: string
  data: Buffer
}

function buildTar(entries: TarEntry[]): Buffer {
  const chunks: Buffer[] = []
  for (const entry of entries) {
    chunks.push(createHeader(entry.name, entry.data.length, Math.floor(Date.now() / 1000), '0'))
    chunks.push(entry.data)
    const padding = (BLOCK_SIZE - (entry.data.length % BLOCK_SIZE)) % BLOCK_SIZE
    if (padding > 0) chunks.push(Buffer.alloc(padding))
  }
  // 归档结束标记：两个空块
  chunks.push(Buffer.alloc(BLOCK_SIZE * 2))
  return Buffer.concat(chunks)
}

/** 从 tar 字节流中提取条目（仅处理普通文件，忽略目录项） */
function readTar(buffer: Buffer): TarEntry[] {
  const entries: TarEntry[] = []
  let offset = 0

  while (offset + BLOCK_SIZE <= buffer.length) {
    const header = buffer.subarray(offset, offset + BLOCK_SIZE)
    // 遇到全零块即结束
    if (header.every((byte) => byte === 0)) break

    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '')
    const prefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '')
    const name = prefix ? `${prefix}/${rawName}` : rawName
    const size = Number.parseInt(header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim() || '0', 8)
    const type = String.fromCharCode(header[156] || 48)

    const dataStart = offset + BLOCK_SIZE
    const dataEnd = dataStart + size
    if (dataEnd > buffer.length) break

    if (type === '0' || type === '\0') {
      entries.push({ name, data: buffer.subarray(dataStart, dataEnd) })
    }

    const padded = Math.ceil(size / BLOCK_SIZE) * BLOCK_SIZE
    offset = dataStart + padded
  }
  return entries
}

// ====================================================
// 数据库导出
// ====================================================

/** 解析 SQLite 数据库文件路径（相对 prisma 目录） */
export function resolveSqlitePath(): string {
  const url = process.env.DATABASE_URL || ''
  if (!url.startsWith('file:')) {
    throw new Error('当前数据库不是 SQLite，无法按文件方式备份')
  }
  const raw = url.slice('file:'.length).split('?')[0]
  return path.resolve(dataRoot(), 'prisma', raw)
}

/**
 * 导出一致性 SQLite 快照。
 *
 * 直接复制数据库文件是不安全的：SQLite 开启 WAL 后，最近的事务仍在
 * `-wal` 文件中，复制主库文件会丢失这些数据甚至得到损坏的库。
 *
 * 策略（按可用性降级）：
 *   1. Prisma `$queryRawUnsafe('VACUUM INTO ...')` —— SQLite 原生在线备份，
 *      事务一致、无需外部 CLI，推荐路径。
 *   2. `sqlite3 .backup` —— 外部 CLI 兜底。
 *   3. 直接复制主库文件 —— 最后手段（会告警，可能丢失 WAL 中未 checkpoint 的数据）。
 */
async function exportSqlite(target: string): Promise<void> {
  const source = resolveSqlitePath()
  if (!(await exists(source))) {
    throw new Error(`数据库文件不存在：${source}`)
  }

  // 1. SQLite 原生在线备份：VACUUM INTO 会生成事务一致的新库文件
  try {
    const { db } = await import('@/lib/db')
    const escaped = target.replace(/'/g, "''")
    await db.$queryRawUnsafe(`VACUUM INTO '${escaped}'`)
    return
  } catch (e) {
    logger.warn('VACUUM INTO 备份失败，尝试 sqlite3 CLI', { error: (e as Error).message })
  }

  // 2. 外部 sqlite3 CLI
  const { execFile } = await import('child_process')
  const { promisify } = await import('util')
  const execFileAsync = promisify(execFile)

  try {
    await execFileAsync('sqlite3', [source, `.backup '${target.replace(/'/g, "''")}'`])
    return
  } catch (e) {
    logger.warn('sqlite3 CLI 不可用，回退为文件复制（可能丢失 WAL 中未落盘的数据）', {
      error: (e as Error).message,
    })
  }

  // 3. 最后手段：直接复制主库文件
  await fs.copyFile(source, target)
}

// ====================================================
// 创建备份
// ====================================================

export interface CreateBackupResult {
  name: string
  size: number
  manifest: BackupManifest
}

/** 创建一份完整备份，返回归档文件名 */
export async function createBackup(platformVersion: string): Promise<CreateBackupResult> {
  if (DB_PROVIDER !== 'sqlite') {
    throw new Error('当前仅支持 SQLite 部署的备份；PostgreSQL 请使用 pg_dump')
  }

  await fs.mkdir(backupRoot(), { recursive: true })

  const now = new Date()
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`
  const suffix = Math.random().toString(16).slice(2, 10)
  const name = `backup-${stamp}-${suffix}.tar.gz`
  const target = backupPath(name)

  // 1. 数据库快照（临时文件）
  const tmpDir = await fs.mkdtemp(path.join(backupRoot(), '.tmp-'))
  const dbFileName = 'database.sqlite'
  const dbSnapshot = path.join(tmpDir, dbFileName)

  const entries: TarEntry[] = []
  const directories: string[] = []
  /** 因路径超长而跳过的文件（记录到清单，避免整个备份失败） */
  const skipped: string[] = []
  let fileCount = 0
  let totalBytes = 0

  try {
    await exportSqlite(dbSnapshot)
    const dbData = await fs.readFile(dbSnapshot)
    entries.push({ name: dbFileName, data: dbData })
    fileCount += 1
    totalBytes += dbData.length

    // 2. 工作空间与上传文件
    for (const dirName of ['workspaces', 'upload']) {
      const root = path.resolve(dataRoot(), dirName)
      if (!(await exists(root))) continue
      const files = await collectFiles(root)
      if (files.length === 0) continue
      directories.push(dirName)
      for (const file of files) {
        const entryName = path.posix.join(dirName, file.relative)
        if (Buffer.byteLength(entryName, 'utf8') > MAX_TAR_PATH) {
          skipped.push(entryName)
          continue
        }
        const data = await fs.readFile(file.absolute)
        entries.push({ name: entryName, data })
        fileCount += 1
        totalBytes += data.length
      }
    }

    // 3. 清单
    const manifest: BackupManifest = {
      version: 1,
      createdAt: now.toISOString(),
      platformVersion,
      database: { provider: DB_PROVIDER, fileName: dbFileName },
      directories,
      fileCount,
      totalBytes,
      skipped,
    }
    entries.push({ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') })

    // 4. 打包压缩
    const tar = buildTar(entries)
    await fs.writeFile(target, zlib.gzipSync(tar, { level: 6 }))

    const stat = await fs.stat(target)
    logger.info('备份创建成功', { name, size: stat.size, fileCount })
    return { name, size: stat.size, manifest }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {})
  }
}

// ====================================================
// 列出 / 删除
// ====================================================

export async function listBackups(): Promise<BackupInfo[]> {
  if (!(await exists(backupRoot()))) return []
  const names = (await fs.readdir(backupRoot())).filter(isValidBackupName)

  const infos: BackupInfo[] = []
  for (const name of names) {
    const full = path.join(backupRoot(), name)
    const stat = await fs.stat(full)
    let manifest: BackupManifest | null = null
    try {
      manifest = await readManifest(full)
    } catch {
      manifest = null
    }
    infos.push({
      name,
      size: stat.size,
      createdAt: manifest?.createdAt ?? stat.mtime.toISOString(),
      manifest,
    })
  }
  return infos.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export async function deleteBackup(name: string): Promise<void> {
  await fs.rm(backupPath(name), { force: true })
  logger.info('备份已删除', { name })
}

/** 解压并读取归档中的 manifest.json */
async function readManifest(archive: string): Promise<BackupManifest> {
  const compressed = await fs.readFile(archive)
  const tar = zlib.gunzipSync(compressed)
  const entry = readTar(tar).find((item) => item.name === 'manifest.json')
  if (!entry) throw new Error('备份缺少 manifest.json')
  return JSON.parse(entry.data.toString('utf8')) as BackupManifest
}

// ====================================================
// 恢复
// ====================================================

export interface RestoreResult {
  restoredFrom: string
  /** 恢复前自动生成的回退快照 */
  safetyBackup: string
  manifest: BackupManifest
  restoredFiles: number
}

/** 校验归档内路径，杜绝路径穿越 */
function resolveSafeJoin(root: string, entryName: string): string {
  const normalized = path.resolve(root, entryName)
  if (!normalized.startsWith(root + path.sep) && normalized !== root) {
    throw new Error(`非法的归档条目路径：${entryName}`)
  }
  return normalized
}

/**
 * 从备份恢复。
 * 会先为当前状态生成一份安全快照，再覆盖数据库与目录。
 */
export async function restoreBackup(name: string, platformVersion: string): Promise<RestoreResult> {
  if (DB_PROVIDER !== 'sqlite') {
    throw new Error('当前仅支持 SQLite 部署的恢复；PostgreSQL 请使用 pg_restore')
  }

  const archive = backupPath(name)
  if (!(await exists(archive))) {
    throw new Error('备份文件不存在')
  }

  const compressed = await fs.readFile(archive)
  const tar = zlib.gunzipSync(compressed)
  const entries = readTar(tar)

  const manifestEntry = entries.find((item) => item.name === 'manifest.json')
  if (!manifestEntry) throw new Error('备份缺少 manifest.json')
  const manifest = JSON.parse(manifestEntry.data.toString('utf8')) as BackupManifest

  const dbEntry = entries.find((item) => item.name === manifest.database.fileName)
  if (!dbEntry) throw new Error('备份缺少数据库文件')

  // 1. 恢复前自动生成安全快照，便于回退
  const safety = await createBackup(platformVersion)

  const cwd = dataRoot()
  let restoredFiles = 0

  // 2. 覆盖数据库
  const dbTarget = resolveSqlitePath()
  await fs.mkdir(path.dirname(dbTarget), { recursive: true })
  const tmpDb = `${dbTarget}.restore-tmp`
  await fs.writeFile(tmpDb, dbEntry.data)
  // WAL/SHM 属于旧数据库状态，恢复后必须丢弃
  await fs.rm(`${dbTarget}-wal`, { force: true }).catch(() => {})
  await fs.rm(`${dbTarget}-shm`, { force: true }).catch(() => {})
  await fs.rename(tmpDb, dbTarget)
  restoredFiles += 1

  // 3. 覆盖目录（先清空再写入，保证与备份一致）
  for (const dirName of ['workspaces', 'upload']) {
    const hasEntries = entries.some((item) => item.name.startsWith(`${dirName}/`))
    if (!hasEntries) continue
    const root = path.resolve(cwd, dirName)
    await fs.rm(root, { recursive: true, force: true })
    await fs.mkdir(root, { recursive: true })
  }

  for (const entry of entries) {
    if (entry.name === 'manifest.json' || entry.name === manifest.database.fileName) continue
    if (!entry.name.includes('/')) continue
    const target = resolveSafeJoin(cwd, entry.name)
    await fs.mkdir(path.dirname(target), { recursive: true })
    await fs.writeFile(target, entry.data)
    restoredFiles += 1
  }

  logger.warn('备份恢复完成', { restoredFrom: name, safetyBackup: safety.name, restoredFiles })
  return {
    restoredFrom: name,
    safetyBackup: safety.name,
    manifest,
    restoredFiles,
  }
}

/** 读取归档原始字节（用于下载） */
export async function readBackupFile(name: string): Promise<Buffer> {
  return fs.readFile(backupPath(name))
}

/** 供单元测试使用的内部实现（不参与业务调用） */
export const __testing = {
  buildTar,
  readTar,
  resolveSafeJoin,
}
