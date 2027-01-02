import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const personalInbox = vi.hoisted(() => ({
  triageInboxBatch: vi.fn(),
  applyInboxTriageBatch: vi.fn(),
}))
const inboxPush = vi.hoisted(() => ({ notifyTriageResultsForAgent: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox', () => personalInbox)
vi.mock('@/lib/personal-inbox-push', () => inboxPush)

import { POST as triageBatch } from '@/app/api/agents/[id]/personal/inbox/triage-batch/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal inbox batch triage route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    personalInbox.triageInboxBatch.mockResolvedValue([{ itemId: 'inbox-1' }])
    personalInbox.applyInboxTriageBatch.mockResolvedValue({
      processed: 1, skipped: 0, archived: 1, snoozed: 0, tasksCreated: 0, errors: [], actions: [],
    })
    inboxPush.notifyTriageResultsForAgent.mockResolvedValue({ selected: 0, attempted: 0 })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST', body: '{}',
    }), params())
    expect(response.status).toBe(401)
    expect(personalInbox.triageInboxBatch).not.toHaveBeenCalled()
  })

  it('requires agent write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST', body: '{}',
    }), params())
    expect(response.status).toBe(403)
    expect(personalInbox.triageInboxBatch).not.toHaveBeenCalled()
  })

  it('generates suggestions in default mode', async () => {
    const response = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST', body: JSON.stringify({ limit: 5 }),
    }), params())
    expect(response.status).toBe(200)
    expect(personalInbox.triageInboxBatch).toHaveBeenCalledWith('agent-1', { limit: 5 })
    expect(personalInbox.applyInboxTriageBatch).not.toHaveBeenCalled()
    const body = await response.json() as { suggestions: Array<{ itemId: string }> }
    expect(body.suggestions[0].itemId).toBe('inbox-1')
    expect(inboxPush.notifyTriageResultsForAgent).toHaveBeenCalledWith(
      'agent-1',
      [expect.objectContaining({ itemId: 'inbox-1' })],
      expect.any(Date)
    )
  })

  it('applies confirmed actions only for the requested agent', async () => {
    const response = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST',
      body: JSON.stringify({
        mode: 'apply',
        itemIds: [' inbox-1 ', 123, ''],
        applyArchive: true,
        applyTask: true,
        snoozeHours: 12,
      }),
    }), params())
    expect(response.status).toBe(200)
    expect(personalInbox.applyInboxTriageBatch).toHaveBeenCalledWith('agent-1', {
      itemIds: ['inbox-1'],
      applyArchive: true,
      applySnooze: false,
      applyTask: true,
      snoozeHours: 12,
    })
    expect(personalInbox.triageInboxBatch).not.toHaveBeenCalled()
    expect(inboxPush.notifyTriageResultsForAgent).not.toHaveBeenCalled()
  })

  it('rejects oversized batch item ids and invalid numeric bounds', async () => {
    const oversized = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST',
      body: JSON.stringify({ mode: 'apply', itemIds: Array.from({ length: 31 }, (_, i) => `inbox-${i}`) }),
    }), params())
    expect(oversized.status).toBe(400)

    const longId = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST',
      body: JSON.stringify({ mode: 'apply', itemIds: ['x'.repeat(129)] }),
    }), params())
    expect(longId.status).toBe(400)

    const badSnooze = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST',
      body: JSON.stringify({ mode: 'apply', itemIds: ['inbox-1'], snoozeHours: 'NaN' }),
    }), params())
    expect(badSnooze.status).toBe(400)

    const badLimit = await triageBatch(request('/api/agents/agent-1/personal/inbox/triage-batch', {
      method: 'POST',
      body: JSON.stringify({ limit: 'NaN' }),
    }), params())
    expect(badLimit.status).toBe(200)
    expect(personalInbox.triageInboxBatch).toHaveBeenCalledWith('agent-1', { limit: 20 })
    expect(personalInbox.applyInboxTriageBatch).not.toHaveBeenCalled()
  })
})
