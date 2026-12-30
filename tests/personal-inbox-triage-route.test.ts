import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const personalInbox = vi.hoisted(() => ({ triageInboxItem: vi.fn() }))
const inboxPush = vi.hoisted(() => ({ notifyTriageResultsForAgent: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox', () => personalInbox)
vi.mock('@/lib/personal-inbox-push', () => inboxPush)

import { POST as triageInbox } from '@/app/api/agents/[id]/personal/inbox/[itemId]/triage/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1', itemId: 'inbox-1' }) }
}

describe('personal inbox triage route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    personalInbox.triageInboxItem.mockResolvedValue({ item: { id: 'inbox-1' }, triage: {} })
    inboxPush.notifyTriageResultsForAgent.mockResolvedValue({ selected: 0, attempted: 0 })
  })

  it('rejects anonymous requests before triage', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await triageInbox(request('/api/agents/agent-1/personal/inbox/inbox-1/triage', { method: 'POST' }), params())
    expect(response.status).toBe(401)
    expect(personalInbox.triageInboxItem).not.toHaveBeenCalled()
  })

  it('rejects users without agent write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await triageInbox(request('/api/agents/agent-1/personal/inbox/inbox-1/triage', { method: 'POST' }), params())
    expect(response.status).toBe(403)
    expect(personalInbox.triageInboxItem).not.toHaveBeenCalled()
  })

  it('scopes triage to the requested agent', async () => {
    const response = await triageInbox(request('/api/agents/agent-1/personal/inbox/inbox-1/triage', { method: 'POST' }), params())
    expect(response.status).toBe(200)
    expect(personalInbox.triageInboxItem).toHaveBeenCalledWith('agent-1', 'inbox-1')
    expect(inboxPush.notifyTriageResultsForAgent).toHaveBeenCalledWith(
      'agent-1',
      [expect.objectContaining({ itemId: 'inbox-1' })],
      expect.any(Date)
    )
  })

  it('returns 404 for missing items', async () => {
    personalInbox.triageInboxItem.mockResolvedValue(null)
    const response = await triageInbox(request('/api/agents/agent-1/personal/inbox/inbox-1/triage', { method: 'POST' }), params())
    expect(response.status).toBe(404)
    expect(inboxPush.notifyTriageResultsForAgent).not.toHaveBeenCalled()
  })
})
