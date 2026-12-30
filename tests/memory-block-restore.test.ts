import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  revisionFindFirst: vi.fn(),
  blockUpsert: vi.fn(),
  blockFindUnique: vi.fn(),
  revisionCreate: vi.fn(),
  blockDeleteMany: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
  db: {
    memoryBlockRevision: {
      findFirst: mocks.revisionFindFirst,
      create: mocks.revisionCreate,
    },
    memoryBlock: {
      upsert: mocks.blockUpsert,
      findUnique: mocks.blockFindUnique,
      deleteMany: mocks.blockDeleteMany,
    },
  },
}))

import { restoreMemoryBlockRevision } from '@/lib/memory-blocks'

describe('memory block restore', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.revisionFindFirst.mockResolvedValue({
      id: 'rev-1',
      agentId: 'agent-1',
      label: 'user_prefs',
      action: 'update',
      contentBefore: '旧偏好',
      contentAfter: '新偏好',
      version: 2,
    })
    mocks.blockFindUnique.mockResolvedValue({
      id: 'mb-1',
      agentId: 'agent-1',
      label: 'user_prefs',
      content: '新偏好',
      pinned: true,
      version: 2,
      updatedBy: '',
    })
    mocks.blockUpsert.mockResolvedValue({
      id: 'mb-1',
      agentId: 'agent-1',
      label: 'user_prefs',
      content: '旧偏好',
      pinned: true,
      version: 3,
      updatedBy: 'user-1',
    })
    mocks.revisionCreate.mockResolvedValue({ id: 'rev-2' })
    mocks.blockDeleteMany.mockResolvedValue({ count: 1 })
  })

  it('restores the previous content by writing it back and appending a revision', async () => {
    const block = await restoreMemoryBlockRevision('agent-1', 'rev-1', 'user-1')

    expect(block?.content).toBe('旧偏好')
    expect(mocks.blockUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId_label: { agentId: 'agent-1', label: 'user_prefs' } },
      update: expect.objectContaining({ content: '旧偏好', updatedBy: 'user-1' }),
    }))
    expect(mocks.revisionCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        label: 'user_prefs',
        contentBefore: '新偏好',
        contentAfter: '旧偏好',
      }),
    }))
  })

  it('removes the block when restoring a creation revision', async () => {
    mocks.revisionFindFirst.mockResolvedValue({
      id: 'rev-create',
      agentId: 'agent-1',
      label: 'temp',
      action: 'create',
      contentBefore: '',
      contentAfter: '新块',
      version: 1,
    })

    const block = await restoreMemoryBlockRevision('agent-1', 'rev-create')

    expect(block).toBeNull()
    expect(mocks.blockDeleteMany).toHaveBeenCalledWith({ where: { agentId: 'agent-1', label: 'temp' } })
  })

  it('returns null for unknown revisions', async () => {
    mocks.revisionFindFirst.mockResolvedValue(null)

    expect(await restoreMemoryBlockRevision('agent-1', 'missing')).toBeNull()
    expect(mocks.blockUpsert).not.toHaveBeenCalled()
  })
})
