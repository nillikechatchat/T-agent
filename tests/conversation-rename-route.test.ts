import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  findUnique: vi.fn(),
  update: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))
vi.mock('@/lib/json-body', () => ({
  readJsonBody: mocks.readJsonBody,
}))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: {
      findUnique: mocks.findUnique,
      update: mocks.update,
    },
  },
}))

import { PATCH } from '@/app/api/conversations/[id]/route'

function request() {
  return new NextRequest('http://localhost/api/conversations/conv-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('conversation rename route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      role: 'user',
    })
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: { title: '  新任务   标题  ' },
    })
    mocks.findUnique.mockResolvedValue({
      id: 'conv-1',
      createdBy: 'user-1',
    })
    mocks.update.mockResolvedValue({
      id: 'conv-1',
      title: '新任务 标题',
      updatedAt: new Date('2027-01-01T00:00:00.000Z'),
    })
  })

  it('normalizes and updates the conversation title', async () => {
    const res = await PATCH(request(), { params: Promise.resolve({ id: 'conv-1' }) })

    expect(res.status).toBe(200)
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conv-1' },
        data: { title: '新任务 标题' },
      })
    )
    expect((await res.json()).conversation.title).toBe('新任务 标题')
  })

  it('updates pinned state', async () => {
    mocks.readJsonBody.mockResolvedValueOnce({ ok: true, body: { pinned: true } })
    mocks.update.mockResolvedValueOnce({
      id: 'conv-1',
      title: '新任务 标题',
      pinned: true,
      updatedAt: new Date('2027-01-01T00:00:00.000Z'),
    })

    const res = await PATCH(request(), { params: Promise.resolve({ id: 'conv-1' }) })

    expect(res.status).toBe(200)
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'conv-1' },
        data: { pinned: true },
      })
    )
    expect((await res.json()).conversation.pinned).toBe(true)
  })

  it('rejects invalid or empty updates', async () => {
    mocks.readJsonBody.mockResolvedValueOnce({ ok: true, body: { pinned: 'yes' } })
    expect(
      (await PATCH(request(), { params: Promise.resolve({ id: 'conv-1' }) })).status
    ).toBe(400)

    mocks.readJsonBody.mockResolvedValueOnce({ ok: true, body: {} })
    expect(
      (await PATCH(request(), { params: Promise.resolve({ id: 'conv-1' }) })).status
    ).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('rejects empty and oversized titles', async () => {
    mocks.readJsonBody.mockResolvedValueOnce({ ok: true, body: { title: '   ' } })
    expect(
      (await PATCH(request(), { params: Promise.resolve({ id: 'conv-1' }) })).status
    ).toBe(400)

    mocks.readJsonBody.mockResolvedValueOnce({
      ok: true,
      body: { title: 'x'.repeat(121) },
    })
    expect(
      (await PATCH(request(), { params: Promise.resolve({ id: 'conv-1' }) })).status
    ).toBe(400)
    expect(mocks.update).not.toHaveBeenCalled()
  })

  it('prevents a user from renaming another user conversation', async () => {
    mocks.findUnique.mockResolvedValue({
      id: 'conv-1',
      createdBy: 'user-2',
    })
    const res = await PATCH(request(), { params: Promise.resolve({ id: 'conv-1' }) })
    expect(res.status).toBe(403)
    expect(mocks.update).not.toHaveBeenCalled()
  })
})
