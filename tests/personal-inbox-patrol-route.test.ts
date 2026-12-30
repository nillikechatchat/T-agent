import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const patrolLib = vi.hoisted(() => ({
  getInboxPatrolDigest: vi.fn(),
  getInboxPatrolHistory: vi.fn(),
  runInboxPatrolForAgent: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox-patrol', () => patrolLib)

import { GET, POST } from '@/app/api/agents/[id]/personal/inbox/patrol/route'

function request(path: string, method = 'GET', body?: unknown) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
      : {}),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal inbox patrol route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    patrolLib.getInboxPatrolDigest.mockResolvedValue(null)
    patrolLib.getInboxPatrolHistory.mockResolvedValue([])
    patrolLib.runInboxPatrolForAgent.mockResolvedValue({
      agentId: 'agent-1',
      dateKey: '2026-12-30',
      ranAt: '2026-12-30T09:00:00.000Z',
      scanned: 1,
      triaged: 1,
      failed: 0,
      remainingUntriaged: 0,
      pendingConfirm: [],
      counts: { reply: 1, task: 0, schedule: 0, archive: 0, merge: 0 },
      pushed: false,
    })
  })

  it('rejects anonymous requests and enforces access rules', async () => {
    sessionGuard.requireSession.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const anonymous = await GET(request('/api/agents/agent-1/personal/inbox/patrol'), params())
    expect(anonymous.status).toBe(401)

    agentAccess.requireAgentAccess.mockResolvedValueOnce(false)
    const notFound = await GET(request('/api/agents/agent-1/personal/inbox/patrol'), params())
    expect(notFound.status).toBe(404)

    agentAccess.requireAgentWriteAccess.mockResolvedValueOnce(false)
    const forbidden = await POST(
      request('/api/agents/agent-1/personal/inbox/patrol', 'POST', {}),
      params()
    )
    expect(forbidden.status).toBe(403)
    expect(patrolLib.runInboxPatrolForAgent).not.toHaveBeenCalled()
  })

  it('returns the latest digest on GET', async () => {
    const latest = {
      agentId: 'agent-1', dateKey: '2026-12-30', ranAt: '2026-12-30T09:00:00.000Z',
      scanned: 3, triaged: 2, failed: 0, remainingUntriaged: 0,
      pendingConfirm: [], counts: { reply: 1, task: 1, schedule: 0, archive: 0, merge: 0 },
      pushed: false,
    }
    patrolLib.getInboxPatrolDigest.mockResolvedValueOnce(latest)
    patrolLib.getInboxPatrolHistory.mockResolvedValueOnce([latest])
    const response = await GET(request('/api/agents/agent-1/personal/inbox/patrol'), params())
    expect(response.status).toBe(200)
    await expect(response.json()).resolves.toEqual({
      digest: latest,
      history: [latest],
    })
  })

  it('clamps maxTriage and runs a patrol on POST', async () => {
    const high = await POST(
      request('/api/agents/agent-1/personal/inbox/patrol', 'POST', { maxTriage: 99 }),
      params()
    )
    expect(high.status).toBe(200)
    expect(patrolLib.runInboxPatrolForAgent).toHaveBeenCalledWith('agent-1', { maxTriage: 5 })

    const custom = await POST(
      request('/api/agents/agent-1/personal/inbox/patrol', 'POST', { maxTriage: 2 }),
      params()
    )
    expect(custom.status).toBe(200)
    expect(patrolLib.runInboxPatrolForAgent).toHaveBeenLastCalledWith('agent-1', { maxTriage: 2 })

    const defaults = await POST(
      request('/api/agents/agent-1/personal/inbox/patrol', 'POST', {}),
      params()
    )
    expect(defaults.status).toBe(200)
    expect(patrolLib.runInboxPatrolForAgent).toHaveBeenLastCalledWith('agent-1', { maxTriage: undefined })
  })
})
