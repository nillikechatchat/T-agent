import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentAccess: vi.fn(), requireAgentWriteAccess: vi.fn() }))
const personalGoals = vi.hoisted(() => ({ deletePersonalGoal: vi.fn() }))
const dbMocks = vi.hoisted(() => ({ goalFindFirst: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-goals', () => personalGoals)
vi.mock('@/lib/db', () => ({ db: { personalGoal: { findFirst: dbMocks.goalFindFirst } } }))

import { DELETE } from '@/app/api/agents/[id]/personal/goals/[goalId]/route'

function params() {
  return { params: Promise.resolve({ id: 'agent-1', goalId: 'goal-1' }) }
}

describe('personal goal delete route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    personalGoals.deletePersonalGoal.mockResolvedValue(true)
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const res = await DELETE(new NextRequest('http://localhost/api/x', { method: 'DELETE' }), params())
    expect(res.status).toBe(401)
    expect(personalGoals.deletePersonalGoal).not.toHaveBeenCalled()
  })

  it('rejects users without write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const res = await DELETE(new NextRequest('http://localhost/api/x', { method: 'DELETE' }), params())
    expect(res.status).toBe(403)
    expect(personalGoals.deletePersonalGoal).not.toHaveBeenCalled()
  })

  it('returns 404 when the goal does not exist for this agent', async () => {
    personalGoals.deletePersonalGoal.mockResolvedValue(false)
    const res = await DELETE(new NextRequest('http://localhost/api/x', { method: 'DELETE' }), params())
    expect(res.status).toBe(404)
  })

  it('deletes the goal and returns its id', async () => {
    const res = await DELETE(new NextRequest('http://localhost/api/x', { method: 'DELETE' }), params())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true, deletedId: 'goal-1' })
    expect(personalGoals.deletePersonalGoal).toHaveBeenCalledWith('agent-1', 'goal-1')
  })
})
