// ====================================================
// 数据库客户端（支持 SQLite + PostgreSQL 双模式）
// 通过 DATABASE_URL 自动判断使用哪种数据库
// - sqlite: file:./prisma/dev.db
// - postgresql: postgresql://user:pass@host:port/dbname
//
// 连接池配置（PostgreSQL）：
// - 通过 DATABASE_URL 的 query 参数配置（?schema=public&connection_limit=10）
// - 或通过环境变量 DATABASE_CONNECTION_LIMIT
// ====================================================

import { PrismaClient } from '@prisma/client'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('db')

// 判断数据库类型
function getDatabaseProvider(): 'sqlite' | 'postgresql' {
  const url = process.env.DATABASE_URL || ''
  if (url.startsWith('postgresql://') || url.startsWith('postgres://')) {
    return 'postgresql'
  }
  return 'sqlite'
}

const provider = getDatabaseProvider()

// 配置 PrismaClient
function createPrismaClient(): PrismaClient {
  const logLevel = process.env.NODE_ENV === 'production'
    ? ['error', 'warn']
    : ['error', 'warn']

  const clientOptions: ConstructorParameters<typeof PrismaClient>[0] = {
    log: logLevel as never,
  }

  // PostgreSQL 连接池配置
  if (provider === 'postgresql') {
    // Prisma 通过 DATABASE_URL 的 connection_limit 参数控制连接池大小
    // 这里仅记录配置信息
    const connectionLimit = process.env.DATABASE_CONNECTION_LIMIT || '10'
    logger.info('数据库连接', {
      provider: 'postgresql',
      connectionLimit,
      url: process.env.DATABASE_URL?.replace(/:[^:@]+@/, ':****@'), // 脱敏
    })
  } else {
    logger.info('数据库连接', { provider: 'sqlite' })
  }

  return new PrismaClient(clientOptions)
}

// 全局单例（避免开发模式热重载时创建多个连接）
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
  sqlitePragmasInitialized: boolean | undefined
}

export const db = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = db
}

// 为 SQLite 启用 WAL 模式与 busy_timeout，减少并发写入时的 SQLITE_BUSY 锁冲突
async function initSqlitePragmas(): Promise<void> {
  if (provider !== 'sqlite' || globalForPrisma.sqlitePragmasInitialized) return
  globalForPrisma.sqlitePragmasInitialized = true
  try {
    if (typeof db.$queryRawUnsafe === 'function') {
      await db.$queryRawUnsafe('PRAGMA journal_mode = WAL;')
      await db.$queryRawUnsafe('PRAGMA busy_timeout = 5000;')
      await db.$queryRawUnsafe('PRAGMA synchronous = NORMAL;')
    }
  } catch (e) {
    globalForPrisma.sqlitePragmasInitialized = false
    logger.warn('SQLite PRAGMA 初始化跳过', { error: (e as Error).message })
  }
}

if (provider === 'sqlite' && process.env.VITEST !== 'true') {
  void initSqlitePragmas()
}

// 导出数据库提供者类型（供其他模块使用）
export const DB_PROVIDER = provider

// 数据库健康检查
export async function checkDatabaseConnection(): Promise<{ ok: boolean; latency?: number; error?: string }> {
  try {
    await initSqlitePragmas()
    const start = Date.now()
    if (provider === 'postgresql') {
      await db.$queryRaw`SELECT 1`
    } else {
      await db.$queryRaw`SELECT 1`
    }
    return { ok: true, latency: Date.now() - start }
  } catch (e) {
    return { ok: false, error: (e as Error).message }
  }
}

// 优雅关闭数据库连接
export async function closeDatabaseConnection(): Promise<void> {
  try {
    await db.$disconnect()
    logger.info('数据库连接已关闭')
  } catch (e) {
    logger.error('数据库连接关闭失败', { error: (e as Error).message })
  }
}
