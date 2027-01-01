import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
}))

vi.mock('redis', () => ({ createClient: mocks.createClient }))

import {
  isRedisConfigured,
  redisDel,
  redisGetJson,
  redisIncrWindow,
  redisSetJson,
  resetRedisStoreForTests,
} from '@/lib/redis-store'

function fakeClient() {
  return {
    on: vi.fn(),
    connect: vi.fn().mockResolvedValue(undefined),
    incr: vi.fn().mockResolvedValue(1),
    pExpire: vi.fn().mockResolvedValue(true),
    pTTL: vi.fn().mockResolvedValue(5000),
    get: vi.fn().mockResolvedValue(null),
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
  }
}

describe('redis-store', () => {
  const originalEnv = process.env
  beforeEach(() => {
    vi.clearAllMocks()
    resetRedisStoreForTests()
    process.env = { ...originalEnv }
    delete process.env.REDIS_URL
  })

  it('未配置 REDIS_URL 时返回 null 并回退内存', async () => {
    expect(isRedisConfigured()).toBe(false)
    expect(await redisIncrWindow('k', 1000)).toBeNull()
    expect(await redisGetJson('k')).toBeNull()
    expect(await redisSetJson('k', { a: 1 }, 1000)).toBe(false)
    expect(await redisDel('k')).toBe(false)
    expect(mocks.createClient).not.toHaveBeenCalled()
  })

  it('配置后固定窗口计数并设置过期', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379'
    const client = fakeClient()
    mocks.createClient.mockReturnValue(client)
    expect(isRedisConfigured()).toBe(true)
    const result = await redisIncrWindow('k', 60_000)
    expect(result).toEqual({ count: 1, ttlMs: 5000 })
    expect(client.incr).toHaveBeenCalledWith('k')
    expect(client.pExpire).toHaveBeenCalledWith('k', 60_000)
  })

  it('读写 JSON 与删除', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379'
    const client = fakeClient()
    client.get.mockResolvedValue(JSON.stringify({ userId: 'u1' }))
    mocks.createClient.mockReturnValue(client)
    expect(await redisGetJson('k')).toEqual({ userId: 'u1' })
    expect(await redisSetJson('k', { a: 1 }, 1000)).toBe(true)
    expect(client.set).toHaveBeenCalledWith('k', JSON.stringify({ a: 1 }), { PX: 1000 })
    expect(await redisDel('k')).toBe(true)
  })

  it('连接失败时回退返回 null 而不是抛错', async () => {
    process.env.REDIS_URL = 'redis://localhost:6379'
    mocks.createClient.mockReturnValue({
      ...fakeClient(),
      connect: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    })
    expect(await redisIncrWindow('k', 1000)).toBeNull()
  })
})
