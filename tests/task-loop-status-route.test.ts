import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  canAccessTaskLoop: vi.fn(),
  updateTaskLoopStatus: vi.fn(),
  taskLoopFindUnique: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/task-loop', () => ({
  canAccessTaskLoop: mocks.canAccessTaskLoop,
  updateTaskLoopStatus: mocks.updateTaskLoopStatus,
}))
vi.mock('@/lib/db', () => ({
  db: { taskLoop: { findUnique: mocks.taskLoopFindUnique } },
}))

import { PATCH } from '@/app/api/task-loops/[id]/route'

const context = { params: Promise.resolve({ id: 'loop-1' }) }
const request = (body: unknown) => new NextRequest('http://localhost/api/task-loops/loop-1', {
  method: 'PATCH',
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

describe('task loop status route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.canAccessTaskLoop.mockResolvedValue(true)
    mocks.taskLoopFindUnique.mockResolvedValue({ id: 'loop-1', status: 'aborted' })
    mocks.updateTaskLoopStatus.mockResolvedValue(undefined)
  })

  it('rejects reactivating a terminal loop', async () => {
    const res = await PATCH(request({ status: 'running' }), context)
    expect(res.status).toBe(409)
    expect(mocks.updateTaskLoopStatus).not.toHaveBeenCalled()
  })

  it('validates status and result types', async () => {
    mocks.taskLoopFindUnique.mockResolvedValue({ id: 'loop-1', status: 'paused' })
    expect((await PATCH(request({ status: 123 }), context)).status).toBe(400)
    expect((await PATCH(request({ status: 'completed', result: 42 }), context)).status).toBe(400)
    expect(mocks.updateTaskLoopStatus).not.toHaveBeenCalled()
  })

  it('allows valid terminal transition', async () => {
    mocks.taskLoopFindUnique.mockResolvedValue({ id: 'loop-1', status: 'paused' })
    const res = await PATCH(request({ status: 'aborted', result: '用户取消' }), context)
    expect(res.status).toBe(200)
    expect(mocks.updateTaskLoopStatus).toHaveBeenCalledWith('loop-1', 'aborted', '用户取消')
  })
})
