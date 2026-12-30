import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const personalGoals = vi.hoisted(() => ({ replanPersonalGoal: vi.fn() }))
const mocks = vi.hoisted(() => ({ goalFindFirst: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-goals', () => personalGoals)
vi.mock('@/lib/db', () => ({ db: { personalGoal: { findFirst: mocks.goalFindFirst } } }))

import { POST as replanGoal } from '@/app/api/agents/[id]/personal/goals/[goalId]/replan/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1', goalId: 'goal-1' }) }
}

describe('personal goal replan route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    mocks.goalFindFirst.mockResolvedValue({ id: 'goal-1' })
    personalGoals.replanPersonalGoal.mockResolvedValue({ id: 'goal-1', replanCount: 1 })
  })

  it('rejects anonymous requests before reading goals', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await replanGoal(request('/api/agents/agent-1/personal/goals/goal-1/replan', { method: 'POST' }), params())
    expect(response.status).toBe(401)
    expect(mocks.goalFindFirst).not.toHaveBeenCalled()
  })

  it('rejects users without write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await replanGoal(request('/api/agents/agent-1/personal/goals/goal-1/replan', { method: 'POST' }), params())
    expect(response.status).toBe(403)
    expect(personalGoals.replanPersonalGoal).not.toHaveBeenCalled()
  })

  it('hides goals that are not scoped to the requested agent', async () => {
    mocks.goalFindFirst.mockResolvedValue(null)
    const response = await replanGoal(request('/api/agents/agent-1/personal/goals/goal-1/replan', { method: 'POST' }), params())
    expect(response.status).toBe(404)
    expect(mocks.goalFindFirst).toHaveBeenCalledWith({
      where: { id: 'goal-1', agentId: 'agent-1' },
      select: { id: true },
    })
  })

  it('returns conflict when the goal is running or at the replan limit', async () => {
    personalGoals.replanPersonalGoal.mockResolvedValue(null)
    const response = await replanGoal(request('/api/agents/agent-1/personal/goals/goal-1/replan', { method: 'POST' }), params())
    expect(response.status).toBe(409)
  })

  it('passes trimmed feedback and returns the replanned goal', async () => {
    const response = await replanGoal(request('/api/agents/agent-1/personal/goals/goal-1/replan', {
      method: 'POST',
      body: JSON.stringify({ feedback: '  改用本地服务  ' }),
    }), params())
    expect(response.status).toBe(200)
    expect(personalGoals.replanPersonalGoal).toHaveBeenCalledWith('goal-1', '改用本地服务')
    const body = await response.json() as { goal: { replanCount: number } }
    expect(body.goal.replanCount).toBe(1)
  })
})
