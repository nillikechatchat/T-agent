import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  agentFindMany: vi.fn(),
  taskFindMany: vi.fn(),
  paperFindMany: vi.fn(),
  newsArticleFindMany: vi.fn(),
  conversationFindMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: {
    agent: { findMany: mocks.agentFindMany },
    task: { findMany: mocks.taskFindMany },
    paper: { findMany: mocks.paperFindMany },
    newsArticle: { findMany: mocks.newsArticleFindMany },
    conversation: { findMany: mocks.conversationFindMany },
  },
}))

import { GET } from '@/app/api/search/route'

describe('unified search ownership scoping', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const mock of [
      mocks.agentFindMany, mocks.taskFindMany, mocks.paperFindMany,
      mocks.newsArticleFindMany, mocks.conversationFindMany,
    ]) mock.mockResolvedValue([])
  })

  it('ANDs ownership with keyword filters for non-admin users', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await GET(new NextRequest('http://localhost/api/search?q=secret'))
    expect(res.status).toBe(200)

    const agentWhere = mocks.agentFindMany.mock.calls[0][0].where
    expect(agentWhere.OR).toBeUndefined()
    expect(agentWhere.AND[0]).toEqual({ OR: [{ createdBy: 'u1' }, { createdBy: '' }] })

    const taskWhere = mocks.taskFindMany.mock.calls[0][0].where
    expect(taskWhere.OR).toBeUndefined()
    expect(taskWhere.AND[0]).toEqual({ OR: [{ createdBy: 'u1' }, { createdBy: '' }] })

    const convWhere = mocks.conversationFindMany.mock.calls[0][0].where
    expect(convWhere.OR).toBeUndefined()
    expect(convWhere.AND[0]).toEqual({ OR: [{ createdBy: 'u1' }, { createdBy: '' }] })
  })

  it('clamps keyword length and keeps global search for admins', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    await GET(new NextRequest(`http://localhost/api/search?q=${'x'.repeat(300)}`))
    const agentWhere = mocks.agentFindMany.mock.calls[0][0].where
    expect(agentWhere.AND).toBeUndefined()
    expect(agentWhere.OR[0]).toEqual({ name: { contains: 'x'.repeat(100) } })
  })
})
