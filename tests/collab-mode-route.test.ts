import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentAccess: vi.fn(),
  getCollabMode: vi.fn(),
  setCollabMode: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/collab-mode', () => ({
  getCollabMode: mocks.getCollabMode,
  setCollabMode: mocks.setCollabMode,
}))

import { PUT } from '@/app/api/agents/[id]/collab-mode/route'

const context = { params: Promise.resolve({ id: 'agent-1' }) }
const request = (body: unknown) => new NextRequest('http://localhost/api/agents/agent-1/collab-mode', {
  method: 'PUT',
  body: typeof body === 'string' ? body : JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

describe('PUT /api/agents/[id]/collab-mode validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.setCollabMode.mockResolvedValue(undefined)
    mocks.getCollabMode.mockResolvedValue('post_audit')
  })

  it('rejects non-string and unknown modes', async () => {
    expect((await PUT(request({ mode: 123 }), context)).status).toBe(400)
    expect((await PUT(request({ mode: 'yolo' }), context)).status).toBe(400)
    expect((await PUT(request({}), context)).status).toBe(400)
    expect(mocks.setCollabMode).not.toHaveBeenCalled()
  })

  it('rejects invalid JSON bodies', async () => {
    expect((await PUT(request('{bad json'), context)).status).toBe(400)
    expect(mocks.setCollabMode).not.toHaveBeenCalled()
  })

  it('accepts valid authorization modes', async () => {
    const res = await PUT(request({ mode: 'post_audit' }), context)
    expect(res.status).toBe(200)
    expect(mocks.setCollabMode).toHaveBeenCalledWith('agent-1', 'post_audit')
  })
})
