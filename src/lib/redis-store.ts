// ====================================================
// 可选的 Redis 共享存储（多实例部署）
//
// 默认不依赖 Redis：未配置 REDIS_URL 时所有能力退回进程内实现，
// 单实例部署行为与之前完全一致。
//
// 配置 REDIS_URL（如 redis://:pass@host:6379/0）后，登录限流、
// 账号锁定、OTP 挑战令牌会写入 Redis，多实例共享同一份状态。
// ====================================================

import type { RedisClientType } from 'redis'
import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('redis-store')

type RedisLike = RedisClientType

const globalForRedis = globalThis as unknown as {
  __tagentRedis?: RedisLike
  __tagentRedisConnecting?: Promise<RedisLike | null>
  __tagentRedisWarned?: boolean
}

export function isRedisConfigured(): boolean {
  return Boolean(process.env.REDIS_URL)
}

function warnOnce(error: unknown) {
  if (globalForRedis.__tagentRedisWarned) return
  globalForRedis.__tagentRedisWarned = true
  logger.warn('Redis 不可用，相关能力退回进程内存（多实例下状态不共享）', {
    error: error instanceof Error ? error.message : String(error),
  })
}

/**
 * 获取共享 Redis 客户端；未配置或连接失败返回 null（调用方回退内存实现）。
 */
export async function getRedis(): Promise<RedisLike | null> {
  if (!isRedisConfigured()) return null
  if (globalForRedis.__tagentRedis) return globalForRedis.__tagentRedis
  if (globalForRedis.__tagentRedisConnecting) return globalForRedis.__tagentRedisConnecting

  globalForRedis.__tagentRedisConnecting = (async () => {
    try {
      const { createClient } = await import('redis')
      const client = createClient({
        url: process.env.REDIS_URL,
        socket: { connectTimeout: 2000, reconnectStrategy: (retries) => Math.min(retries * 200, 2000) },
      })
      client.on('error', (err: unknown) => warnOnce(err))
      await client.connect()
      globalForRedis.__tagentRedis = client as RedisLike
      return client as RedisLike
    } catch (error) {
      warnOnce(error)
      return null
    } finally {
      globalForRedis.__tagentRedisConnecting = undefined
    }
  })()
  return globalForRedis.__tagentRedisConnecting
}

/**
 * 固定窗口计数：返回窗口内当前计数（首次调用置 1），并设置 TTL。
 */
export async function redisIncrWindow(
  key: string,
  windowMs: number
): Promise<{ count: number; ttlMs: number } | null> {
  const client = await getRedis()
  if (!client) return null
  try {
    const count = await client.incr(key)
    if (count === 1) {
      await client.pExpire(key, windowMs)
    }
    const ttl = await client.pTTL(key)
    return { count, ttlMs: ttl > 0 ? ttl : windowMs }
  } catch (error) {
    warnOnce(error)
    return null
  }
}

export async function redisGetJson<T>(key: string): Promise<T | null> {
  const client = await getRedis()
  if (!client) return null
  try {
    const raw = await client.get(key)
    if (!raw) return null
    return JSON.parse(raw) as T
  } catch (error) {
    warnOnce(error)
    return null
  }
}

export async function redisSetJson(key: string, value: unknown, ttlMs: number): Promise<boolean> {
  const client = await getRedis()
  if (!client) return false
  try {
    await client.set(key, JSON.stringify(value), { PX: Math.max(1, Math.trunc(ttlMs)) })
    return true
  } catch (error) {
    warnOnce(error)
    return false
  }
}

export async function redisDel(key: string): Promise<boolean> {
  const client = await getRedis()
  if (!client) return false
  try {
    await client.del(key)
    return true
  } catch (error) {
    warnOnce(error)
    return false
  }
}

export function resetRedisStoreForTests(): void {
  globalForRedis.__tagentRedis = undefined
  globalForRedis.__tagentRedisConnecting = undefined
  globalForRedis.__tagentRedisWarned = false
}
