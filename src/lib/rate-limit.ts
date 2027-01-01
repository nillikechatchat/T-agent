// ====================================================
// 速率限制器（内存 Map 实现，单进程）
// 企业级产品可在后续升级为 Redis 分布式限流（P2 阶段）
// 支持：固定窗口 + 滑动窗口（token bucket）
// ====================================================

import { NextResponse } from 'next/server'
import { redisIncrWindow } from '@/lib/redis-store'

interface RateLimitEntry {
  count: number
  resetAt: number
}

// 全局存储：key → 限流状态
const MAX_STORE_SIZE = 10_000
const CLEANUP_INTERVAL = 5 * 60 * 1000 // 5 分钟

const globalForRateLimit = globalThis as unknown as {
  __tagentRateLimitStore?: Map<string, RateLimitEntry>
  __tagentRateLimitLastCleanup?: number
}
const store = globalForRateLimit.__tagentRateLimitStore ?? new Map<string, RateLimitEntry>()
if (process.env.NODE_ENV !== 'production') {
  globalForRateLimit.__tagentRateLimitStore = store
}

function cleanup(force = false) {
  const now = Date.now()
  const lastCleanup = globalForRateLimit.__tagentRateLimitLastCleanup ?? 0
  if (!force && now - lastCleanup < CLEANUP_INTERVAL && store.size < MAX_STORE_SIZE) return
  globalForRateLimit.__tagentRateLimitLastCleanup = now
  for (const [k, v] of store) {
    if (v.resetAt <= now) store.delete(k)
  }
  while (store.size >= MAX_STORE_SIZE) {
    const oldestKey = store.keys().next().value
    if (!oldestKey) break
    store.delete(oldestKey)
  }
}

export interface RateLimitOptions {
  max: number       // 窗口内最大请求数
  windowMs: number  // 窗口大小（毫秒）
}

/**
 * 速率限制检查（固定窗口算法）
 * @param key 限流键（如 `chat-stream:userId123`）
 * @param options 限流参数
 * @returns null 表示放行，NextResponse 表示被限流（直接返回给客户端）
 */
export async function rateLimit(key: string, options: RateLimitOptions): Promise<NextResponse | null> {
  // 多实例部署：配置 REDIS_URL 后使用共享计数（失败自动退回内存实现）
  const shared = await redisIncrWindow(`tagent:rl:${key}`, options.windowMs)
  if (shared) {
    if (shared.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil(shared.ttlMs / 1000))
      return NextResponse.json(
        {
          error: '请求过于频繁，请稍后再试',
          code: 'RATE_LIMITED',
          retryAfter,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(retryAfter),
            'X-RateLimit-Limit': String(options.max),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(Math.floor((Date.now() + shared.ttlMs) / 1000)),
          },
        }
      )
    }
    return null
  }

  cleanup()
  const now = Date.now()
  const entry = store.get(key)

  if (!entry || entry.resetAt <= now) {
    // 新窗口
    if (store.size >= MAX_STORE_SIZE) cleanup(true)
    store.set(key, { count: 1, resetAt: now + options.windowMs })
    return null
  }

  entry.count++
  if (entry.count > options.max) {
    const retryAfter = Math.ceil((entry.resetAt - now) / 1000)
    return NextResponse.json(
      {
        error: '请求过于频繁，请稍后再试',
        code: 'RATE_LIMITED',
        retryAfter,
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(retryAfter),
          'X-RateLimit-Limit': String(options.max),
          'X-RateLimit-Remaining': '0',
          'X-RateLimit-Reset': String(Math.floor(entry.resetAt / 1000)),
        },
      }
    )
  }

  return null
}

/**
 * 通用速率限制中间件包装器
 * 包装任意 API 路由处理函数，自动应用速率限制
 */
export function withRateLimit<T extends (...args: never[]) => Promise<unknown>>(
  handler: T,
  keyFn: (...args: Parameters<T>) => string,
  options: RateLimitOptions
): T {
  return (async (...args: Parameters<T>) => {
    const key = keyFn(...args)
    const limited = await rateLimit(key, options)
    if (limited) return limited
    return handler(...args)
  }) as T
}

// ====================================================
// 预设限流策略
//
// 只保留真正有调用方的预设。登录与 OTP 在各自路由里用更严格的专用策略
// （登录 15 分钟 5 次、OTP 每用户每分钟 5 次 + 每 IP 每分钟 15 次），
// 此处不再重复定义 loginRateLimit / otpRateLimit，避免两套阈值并存造成误判。
// ====================================================

// MCP 工具调用：每用户每分钟 20 次
export function mcpRateLimit(userId: string): Promise<NextResponse | null> {
  return rateLimit(`mcp:${userId}`, { max: 20, windowMs: 60_000 })
}
