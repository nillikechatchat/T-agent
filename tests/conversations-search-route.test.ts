import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  findMany: vi.fn(),
  requireAgentAccess: vi.fn(),
  findUnique: vi.fn(),
  create: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: {
      findMany: mocks.findMany,
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      create: mocks.create,
    },
    agent: { findUnique: mocks.findUnique },
  },
}))

import { GET } from '@/app/api/conversations/route'

const request = (search: string) =>
  new NextRequest(`http://localhost/api/conversations${search}`)

describe('GET /api/conversations search', () => {
  beforeEach(() => {
    mocks.requireSession.mockReset().mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.findMany.mockReset().mockResolvedValue([])
    mocks.requireAgentAccess.mockReset().mockResolvedValue({ id: 'agent-1', createdBy: '' })
  })

  it('rejects unauthorized agentId before querying conversations', async () => {
    mocks.requireAgentAccess.mockResolvedValue(null)
    const res = await GET(request('?agentId=agent-1'))
    expect(res.status).toBe(404)
    expect(mocks.findMany).not.toHaveBeenCalled()
  })

  it('returns conversations without a content filter when q is empty', async () => {
    await GET(request('?agentId=agent-1'))
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { agentId: 'agent-1', OR: [{ createdBy: 'u1' }, { createdBy: '' }] },
      include: expect.objectContaining({
        messages: expect.objectContaining({ take: 1 }),
      }),
    }))
  })

  it('searches both conversation titles and message contents for regular users', async () => {
    await GET(request('?agentId=agent-1&q=调研'))
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        agentId: 'agent-1',
        AND: expect.arrayContaining([
          { OR: [{ createdBy: 'u1' }, { createdBy: '' }] },
          {
            OR: [
              { title: { contains: '调研' } },
              { messages: { some: { content: { contains: '调研' } } } },
            ],
          },
        ]),
      }),
    }))
  })

  it('clamps overly long queries', async () => {
    await GET(request(`?q=${'x'.repeat(300)}`))
    const where = mocks.findMany.mock.calls[0][0].where
    expect(where.AND).toContainEqual({
      OR: [
        { title: { contains: 'x'.repeat(100) } },
        { messages: { some: { content: { contains: 'x'.repeat(100) } } } },
      ],
    })
  })
})
