import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  deleteMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    memory: {
      findMany: mocks.findMany,
      deleteMany: mocks.deleteMany,
    },
  },
}))

import { cleanupAllStaleCheckpoints } from '@/lib/memory-growth'

describe('cleanupAllStaleCheckpoints', () => {
  beforeEach(() => {
    mocks.findMany.mockReset()
    mocks.deleteMany.mockReset()
  })

  it('按会话保留最近 N 条并删除多余检查点', async () => {
    const rows = [
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `a-${i}`,
        sourceId: 'conv-a',
        createdAt: new Date(1000 - i),
      })),
      { id: 'b-0', sourceId: 'conv-b', createdAt: new Date(1000) },
    ]
    mocks.findMany.mockResolvedValue(rows)
    mocks.deleteMany.mockResolvedValue({ count: 2 })

    const deleted = await cleanupAllStaleCheckpoints(2)
    expect(deleted).toBe(2)
    expect(mocks.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a-2', 'a-3'] } },
    })
  })

  it('没有超出保留数量时不做删除', async () => {
    mocks.findMany.mockResolvedValue([
      { id: 'x', sourceId: 'conv-x', createdAt: new Date(1) },
    ])
    expect(await cleanupAllStaleCheckpoints(30)).toBe(0)
    expect(mocks.deleteMany).not.toHaveBeenCalled()
  })

  it('数据库异常时返回 0 而不是抛出', async () => {
    mocks.findMany.mockRejectedValue(new Error('boom'))
    expect(await cleanupAllStaleCheckpoints(2)).toBe(0)
  })
})
