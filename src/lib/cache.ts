// ====================================================
// 缓存层（LRU + TTL）
// 通用缓存工具，用于热点数据加速
// 特性：
// 1. LRU 淘汰策略（容量满时淘汰最久未使用）
// 2. TTL 过期（可选，到期自动失效）
// 3. 线程安全（单进程，Map 操作原子）
// 4. 命中率统计
// 5. 缓存装饰器（包装异步函数，自动缓存结果）
// ====================================================

import { createNamedLogger } from '@/lib/logger'

const logger = createNamedLogger('cache')

interface CacheEntry<V> {
  value: V
  expireAt: number | null // null 表示永不过期
  lastAccessed: number
}

export interface CacheOptions {
  maxSize?: number       // 最大条目数（默认 1000）
  defaultTtl?: number    // 默认 TTL（毫秒），null 表示永不过期
}

export class LRUCache<K = string, V = unknown> {
  private store = new Map<K, CacheEntry<V>>()
  private maxSize: number
  private defaultTtl: number | null
  // 统计
  private hits = 0
  private misses = 0

  constructor(options: CacheOptions = {}) {
    this.maxSize = options.maxSize ?? 1000
    this.defaultTtl = options.defaultTtl ?? null
  }

  // 获取缓存值
  get(key: K): V | undefined {
    const entry = this.store.get(key)
    if (!entry) {
      this.misses++
      return undefined
    }

    // 检查过期
    if (entry.expireAt !== null && Date.now() > entry.expireAt) {
      this.store.delete(key)
      this.misses++
      return undefined
    }

    // LRU：移到末尾（Map 保持插入顺序，末尾是最近使用的）
    this.store.delete(key)
    entry.lastAccessed = Date.now()
    this.store.set(key, entry)
    this.hits++
    return entry.value
  }

  // 设置缓存值
  set(key: K, value: V, ttl?: number | null): void {
    // 容量满时淘汰最久未使用（Map 第一个元素）
    if (this.store.size >= this.maxSize && !this.store.has(key)) {
      const oldestKey = this.store.keys().next().value
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey)
      }
    }

    const expireAt = ttl !== undefined
      ? (ttl === null ? null : Date.now() + ttl)
      : (this.defaultTtl !== null ? Date.now() + this.defaultTtl : null)

    this.store.set(key, { value, expireAt, lastAccessed: Date.now() })
  }

  // 删除缓存值
  delete(key: K): boolean {
    return this.store.delete(key)
  }

  // 清空缓存
  clear(): void {
    this.store.clear()
    this.hits = 0
    this.misses = 0
  }

  // 当前大小
  get size(): number {
    return this.store.size
  }

  // 命中率
  get hitRate(): number {
    const total = this.hits + this.misses
    return total > 0 ? this.hits / total : 0
  }

  // 统计信息
  getStats() {
    return {
      size: this.store.size,
      maxSize: this.maxSize,
      hits: this.hits,
      misses: this.misses,
      hitRate: this.hitRate,
    }
  }

  // 清理过期条目（定期调用）
  cleanup(): number {
    let removed = 0
    const now = Date.now()
    for (const [key, entry] of this.store) {
      if (entry.expireAt !== null && now > entry.expireAt) {
        this.store.delete(key)
        removed++
      }
    }
    if (removed > 0) {
      logger.debug('清理过期缓存', { removed, remaining: this.store.size })
    }
    return removed
  }
}

// ====================================================
// 缓存装饰器：包装异步函数，自动缓存结果
// ====================================================

/**
 * 缓存包装器
 * @param fn 原始异步函数
 * @param options 缓存选项
 * @param keyFn 生成缓存 key 的函数（默认用 JSON.stringify 参数）
 */
export function cached<TArgs extends unknown[], TResult>(
  fn: (...args: TArgs) => Promise<TResult>,
  options: CacheOptions & { keyFn?: (...args: TArgs) => string } = {}
): (...args: TArgs) => Promise<TResult> {
  const cache = new LRUCache<string, TResult>(options)
  const keyFn = options.keyFn || ((...args: TArgs) => JSON.stringify(args))

  return async (...args: TArgs): Promise<TResult> => {
    const key = keyFn(...args)
    const cached_value = cache.get(key)
    if (cached_value !== undefined) {
      return cached_value
    }
    const result = await fn(...args)
    cache.set(key, result)
    return result
  }
}

// ====================================================
// 预定义缓存实例
// ====================================================

// 模型列表缓存（5 分钟 TTL）
export const modelListCache = new LRUCache<string, unknown[]>({
  maxSize: 50,
  defaultTtl: 5 * 60 * 1000,
})

// Agent 配置缓存（1 分钟 TTL）
export const agentConfigCache = new LRUCache<string, unknown>({
  maxSize: 200,
  defaultTtl: 60 * 1000,
})

// 用户 session 缓存（30 秒 TTL）
export const sessionCache = new LRUCache<string, unknown>({
  maxSize: 500,
  defaultTtl: 30 * 1000,
})

// 定期清理过期缓存（每 5 分钟）
let cleanupTimer: ReturnType<typeof setInterval> | null = null

export function startCacheCleanup(): void {
  if (cleanupTimer) return
  cleanupTimer = setInterval(() => {
    modelListCache.cleanup()
    agentConfigCache.cleanup()
    sessionCache.cleanup()
  }, 5 * 60 * 1000)
  if (cleanupTimer && typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref()
  }
}

export function stopCacheCleanup(): void {
  if (cleanupTimer) {
    clearInterval(cleanupTimer)
    cleanupTimer = null
  }
}
