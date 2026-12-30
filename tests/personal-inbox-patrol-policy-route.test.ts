import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const patrolLib = vi.hoisted(() => ({
  getInboxPatrolPolicy: vi.fn(),
  saveInboxPatrolPolicy: vi.fn(),
  rollbackInboxPatrolPolicy: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox-patrol', () => patrolLib)

import { GET, PUT } from '@/app/api/agents/[id]/personal/inbox/patrol/policy/route'

function request(method: 'GET' | 'PUT', body?: unknown) {
  return new NextRequest('http://localhost/api/agents/agent-1/personal/inbox/patrol/policy', {
    method,
    ...(body !== undefined
      ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
      : {}),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

const POLICY = {
  enabled: true,
  minPriority: 'high',
  autoArchive: true,
  autoTask: false,
  maxPerRun: 3,
}

describe('personal inbox patrol policy route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    patrolLib.getInboxPatrolPolicy.mockResolvedValue(POLICY)
    patrolLib.saveInboxPatrolPolicy.mockResolvedValue(POLICY)
  patrolLib.rollbackInboxPatrolPolicy.mockResolvedValue(POLICY)
  })

  it('rejects anonymous reads', async () => {
    sessionGuard.requireSession.mockResolvedValueOnce({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await GET(request('GET'), params())
    expect(response.status).toBe(401)
  })

  it('returns the current policy for authorized readers', async () => {
    const response = await GET(request('GET'), params())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ policy: POLICY })
    expect(patrolLib.getInboxPatrolPolicy).toHaveBeenCalledWith('agent-1')
  })

  it('PUT requires write access and a JSON object', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValueOnce(false)
    const forbidden = await PUT(request('PUT', POLICY), params())
    expect(forbidden.status).toBe(403)
    expect(patrolLib.saveInboxPatrolPolicy).not.toHaveBeenCalled()

    const invalid = await PUT(request('PUT', []), params())
    expect(invalid.status).toBe(400)
  })

  it('persists the normalized policy', async () => {
    const response = await PUT(request('PUT', POLICY), params())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ policy: POLICY })
    expect(patrolLib.saveInboxPatrolPolicy).toHaveBeenCalledWith('agent-1', POLICY, {
      actor: 'manual',
    })
  })

  it('rolls back to a stored policy version', async () => {
    const response = await PUT(request('PUT', { rollbackFromVersion: 2 }), params())
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ policy: POLICY })
    expect(patrolLib.rollbackInboxPatrolPolicy).toHaveBeenCalledWith('agent-1', 2)
  })

  it('rejects invalid rollback versions', async () => {
    const invalid = await PUT(request('PUT', { rollbackFromVersion: 0 }), params())
    expect(invalid.status).toBe(400)
    expect(patrolLib.rollbackInboxPatrolPolicy).not.toHaveBeenCalled()
  })
})
