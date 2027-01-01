import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  getKnowledge: vi.fn(),
  updateKnowledge: vi.fn(),
  deleteKnowledge: vi.fn(),
  requireAgentAccess: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/knowledge', () => ({
  getKnowledge: mocks.getKnowledge,
  updateKnowledge: mocks.updateKnowledge,
  deleteKnowledge: mocks.deleteKnowledge,
}))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))

import { PATCH } from '@/app/api/knowledge/[id]/route'

const context = { params: Promise.resolve({ id: 'k1' }) }
const request = (body: unknown) => new NextRequest('http://localhost/api/knowledge/k1', {
  method: 'PATCH',
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

const existing = {
  id: 'k1',
  title: '旧标题',
  content: '旧内容',
  createdBy: 'u1',
  status: 'active',
  tags: '',
}

describe('PATCH /api/knowledge/[id] field whitelist', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getKnowledge.mockResolvedValue(existing)
    mocks.updateKnowledge.mockResolvedValue({ ...existing, title: '新标题' })
    mocks.requireAgentAccess.mockResolvedValue(true)
  })

  it('only forwards allowed fields and strips createdBy/id', async () => {
    await PATCH(request({ title: '新标题', createdBy: 'hacker', id: 'other', tags: ['a'] }), context)
    expect(mocks.updateKnowledge).toHaveBeenCalledWith('k1', {
      title: '新标题',
      tags: ['a'],
    })
  })

  it('rejects invalid field types and status', async () => {
    expect((await PATCH(request({ title: 123 }), context)).status).toBe(400)
    expect((await PATCH(request({ status: 'deleted' }), context)).status).toBe(400)
    expect((await PATCH(request({ agentId: 1 }), context)).status).toBe(400)
    expect(mocks.updateKnowledge).not.toHaveBeenCalled()
  })

  it('allows clearing agentId and sourceUrl', async () => {
    await PATCH(request({ agentId: null, sourceUrl: null }), context)
    expect(mocks.updateKnowledge).toHaveBeenCalledWith('k1', { agentId: null, sourceUrl: null })
  })
})
