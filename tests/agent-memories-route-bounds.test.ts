import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentAccess: vi.fn(),
  retrieve: vi.fn(),
  list: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/local-runtime', () => ({
  localRuntime: { memory: { retrieve: mocks.retrieve, list: mocks.list } },
}))
vi.mock('@/lib/db', () => ({ db: {} }))

import { GET } from '@/app/api/agents/[id]/memories/route'

const context = { params: Promise.resolve({ id: 'agent-1' }) }

describe('agent memories route bounds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.list.mockResolvedValue({ memories: [], total: 0 })
    mocks.retrieve.mockResolvedValue([])
  })

  it('clamps invalid limit and negative offset', async () => {
    const res = await GET(new NextRequest('http://localhost/api/agents/agent-1/memories?limit=9999&offset=-5'), context)
    expect(res.status).toBe(200)
    expect(mocks.list).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      limit: 200,
      offset: 0,
    }))
  })

  it('truncates long search queries before retrieving', async () => {
    const res = await GET(new NextRequest(`http://localhost/api/agents/agent-1/memories?q=${'x'.repeat(600)}`), context)
    expect(res.status).toBe(200)
    expect(mocks.retrieve).toHaveBeenCalledWith('agent-1', 'x'.repeat(500), expect.objectContaining({ limit: 50 }))
  })
})
