import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const patrolLib = vi.hoisted(() => ({ applyInboxPatrolDigest: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox-patrol', () => patrolLib)

import { POST } from '@/app/api/agents/[id]/personal/inbox/patrol/apply/route'

function request(body?: unknown) {
  return new NextRequest('http://localhost/api/agents/agent-1/personal/inbox/patrol/apply', {
    method: 'POST',
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
      : {}),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal inbox patrol apply route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    patrolLib.applyInboxPatrolDigest.mockResolvedValue({
      applied: {
        processed: 1, skipped: 0, archived: 0, snoozed: 0, tasksCreated: 1, errors: [], actions: [],
      },
      digest: { agentId: 'agent-1', pendingConfirm: [] },
    })
  })

  it('rejects anonymous and unauthorized writes', async () => {
    sessionGuard.requireSession.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const anonymous = await POST(request({}), params())
    expect(anonymous.status).toBe(401)

    agentAccess.requireAgentWriteAccess.mockResolvedValueOnce(false)
    const forbidden = await POST(request({}), params())
    expect(forbidden.status).toBe(403)
    expect(patrolLib.applyInboxPatrolDigest).not.toHaveBeenCalled()
  })

  it('maps apply options and returns the batch result', async () => {
    const response = await POST(request({
      itemIds: [' inbox-task ', 123, ''],
      applySnooze: true,
      snoozeHours: 12,
    }), params())
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      result: expect.objectContaining({ processed: 1, tasksCreated: 1 }),
      digest: { agentId: 'agent-1', pendingConfirm: [] },
    })
    expect(patrolLib.applyInboxPatrolDigest).toHaveBeenCalledWith('agent-1', {
      applyArchive: true,
      applyTask: true,
      applySnooze: true,
      snoozeHours: 12,
      itemIds: ['inbox-task'],
    })
  })

  it('returns 409 when the digest has nothing to apply', async () => {
    patrolLib.applyInboxPatrolDigest.mockResolvedValueOnce({
      applied: null,
      digest: { agentId: 'agent-1', pendingConfirm: [] },
    })
    const response = await POST(request({}), params())
    expect(response.status).toBe(409)
  })
})
