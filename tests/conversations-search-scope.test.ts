import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  conversationFindMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findMany: mocks.conversationFindMany },
  },
}))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: vi.fn() }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: vi.fn() }))

import { GET } from '@/app/api/conversations/route'

describe('conversation search scoping', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.conversationFindMany.mockResolvedValue([])
  })

  it('keeps ownership filter ANDed with keyword search for non-admin users', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/conversations?q=secret'))
    expect(res.status).toBe(200)
    const where = mocks.conversationFindMany.mock.calls[0][0].where
    expect(where.OR).toBeUndefined()
    expect(where.AND[0]).toEqual({ OR: [{ createdBy: 'u1' }, { createdBy: '' }] })
    expect(where.AND[1]).toEqual({
      OR: [
        { title: { contains: 'secret' } },
        { messages: { some: { content: { contains: 'secret' } } } },
      ],
    })
  })

  it('does not narrow by owner for admins while still applying keywords', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    await GET(new NextRequest('http://localhost/api/conversations?q=secret'))
    const where = mocks.conversationFindMany.mock.calls[0][0].where
    expect(where.AND).toEqual([
      {
        OR: [
          { title: { contains: 'secret' } },
          { messages: { some: { content: { contains: 'secret' } } } },
        ],
      },
    ])
  })
})
