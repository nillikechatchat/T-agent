import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  memoryFindMany: vi.fn(),
  memoryUpdateMany: vi.fn().mockResolvedValue({ count: 1 }),
}))

vi.mock('@/lib/db', () => ({
  db: {
    memory: {
      findMany: mocks.memoryFindMany,
      updateMany: mocks.memoryUpdateMany,
    },
  },
}))

vi.mock('@/lib/llm', () => ({
  chatCompletion: vi.fn(),
  resolveModel: vi.fn(),
}))

vi.mock('@/lib/local-runtime', async (importOriginal) => importOriginal())

import * as runtime from '@/lib/local-runtime'

function memory(id: string, content: string, importance: number) {
  const now = new Date()
  return {
    id,
    agentId: 'agent-1',
    type: 'long_term',
    category: 'fact',
    content,
    summary: '',
    importance,
    accessCount: 0,
    decay: 1,
    source: 'conversation',
    sourceId: '',
    tags: '',
    metadata: '{}',
    createdAt: now,
    lastAccessed: now,
    consolidated: false,
  }
}

describe('memory retrieval ranking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.memoryUpdateMany.mockResolvedValue({ count: 1 })
  })

  it('ranks relevant Chinese memories ahead of generic high-importance matches', async () => {
    mocks.memoryFindMany.mockResolvedValue([
      memory('generic', '其他内容，只是偶然包含记忆二字', 0.99),
      memory('relevant', '智能体记忆检索采用混合排序与时间衰减', 0.5),
    ])

    const results = await runtime.localRuntime.memory.retrieve('agent-1', '记忆检索', {
      limit: 1,
      trackAccess: false,
    })

    expect(results).toHaveLength(1)
    expect(results[0].id).toBe('relevant')
    const where = mocks.memoryFindMany.mock.calls[0][0].where
    expect(where.agentId).toBe('agent-1')
    expect(where.AND[0].OR.length).toBeGreaterThan(0)
    expect(mocks.memoryUpdateMany).not.toHaveBeenCalled()
  })
})
