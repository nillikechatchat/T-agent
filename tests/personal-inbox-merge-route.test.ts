import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const personalInbox = vi.hoisted(() => ({ mergeInboxItems: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox', () => personalInbox)

import { POST as mergeInbox } from '@/app/api/agents/[id]/personal/inbox/[itemId]/merge/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1', itemId: 'inbox-2' }) }
}

describe('personal inbox merge route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    personalInbox.mergeInboxItems.mockResolvedValue({
      ok: true, reused: false, target: { id: 'inbox-1' }, source: { id: 'inbox-2' },
    })
  })

  it('rejects anonymous requests before merge', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await mergeInbox(request('/api/agents/agent-1/personal/inbox/inbox-2/merge', {
      method: 'POST', body: JSON.stringify({ targetId: 'inbox-1' }),
    }), params())
    expect(response.status).toBe(401)
    expect(personalInbox.mergeInboxItems).not.toHaveBeenCalled()
  })

  it('rejects users without agent write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await mergeInbox(request('/api/agents/agent-1/personal/inbox/inbox-2/merge', {
      method: 'POST', body: JSON.stringify({ targetId: 'inbox-1' }),
    }), params())
    expect(response.status).toBe(403)
    expect(personalInbox.mergeInboxItems).not.toHaveBeenCalled()
  })

  it('requires a target id', async () => {
    const response = await mergeInbox(request('/api/agents/agent-1/personal/inbox/inbox-2/merge', {
      method: 'POST', body: '{}',
    }), params())
    expect(response.status).toBe(400)
    expect(personalInbox.mergeInboxItems).not.toHaveBeenCalled()
  })

  it.each([
    ['invalid', 400],
    ['target_closed', 409],
    ['not_found', 404],
  ] as const)('maps %s to %s', async (reason, status) => {
    personalInbox.mergeInboxItems.mockResolvedValue({ ok: false, reason })
    const response = await mergeInbox(request('/api/agents/agent-1/personal/inbox/inbox-2/merge', {
      method: 'POST', body: JSON.stringify({ targetId: 'inbox-1' }),
    }), params())
    expect(response.status).toBe(status)
  })

  it('merges with the requested target and returns both records', async () => {
    const response = await mergeInbox(request('/api/agents/agent-1/personal/inbox/inbox-2/merge', {
      method: 'POST', body: JSON.stringify({ targetId: '  inbox-1  ' }),
    }), params())
    expect(response.status).toBe(200)
    expect(personalInbox.mergeInboxItems).toHaveBeenCalledWith('agent-1', 'inbox-2', 'inbox-1')
    const body = await response.json() as { target: { id: string }; reused: boolean }
    expect(body.target.id).toBe('inbox-1')
    expect(body.reused).toBe(false)
  })
})
