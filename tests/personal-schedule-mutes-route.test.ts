import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const muteLib = vi.hoisted(() => ({
  listScheduleMutes: vi.fn(),
  saveScheduleMutes: vi.fn(),
  removeScheduleMute: vi.fn(),
}))
const dbMock = vi.hoisted(() => ({
  agentFindUnique: vi.fn(),
  goalFindMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-schedule-mutes', () => muteLib)
vi.mock('@/lib/db', () => ({
  db: {
    agent: { findUnique: dbMock.agentFindUnique },
    personalGoal: { findMany: dbMock.goalFindMany },
  },
}))

import {
  DELETE as removeMuteRoute,
  GET as listMutesRoute,
  POST as muteStepRoute,
} from '@/app/api/agents/[id]/personal/schedule/mutes/route'

function request(method: string, body?: unknown) {
  return new NextRequest('http://localhost/api/agents/agent-1/personal/schedule/mutes', {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal schedule mutes route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-2' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    dbMock.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    dbMock.goalFindMany.mockResolvedValue([
      {
        id: 'goal-1',
        title: '完成个人知识库',
        steps: [{ id: 'step-1', title: '盘点资料' }],
      },
    ])
    muteLib.listScheduleMutes.mockResolvedValue([
      { agentId: 'agent-1', goalId: 'goal-1', stepId: 'step-1', until: '2026-12-31T00:00:00.000Z' },
    ])
    muteLib.saveScheduleMutes.mockResolvedValue(1)
    muteLib.removeScheduleMute.mockResolvedValue(true)
  })

  it('GET rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await listMutesRoute(request('GET'), params())
    expect(response.status).toBe(401)
    expect(muteLib.listScheduleMutes).not.toHaveBeenCalled()
  })

  it('GET returns mutes with goal and step titles using the agent owner', async () => {
    const response = await listMutesRoute(request('GET'), params())
    expect(response.status).toBe(200)
    expect(muteLib.listScheduleMutes).toHaveBeenCalledWith('user-1', 'agent-1')
    expect(await response.json()).toEqual({
      mutes: [{
        goalId: 'goal-1',
        stepId: 'step-1',
        until: '2026-12-31T00:00:00.000Z',
        goalTitle: '完成个人知识库',
        stepTitle: '盘点资料',
      }],
    })
  })

  it('GET skips goal lookup when nothing is muted', async () => {
    muteLib.listScheduleMutes.mockResolvedValue([])
    const response = await listMutesRoute(request('GET'), params())
    expect(await response.json()).toEqual({ mutes: [] })
    expect(dbMock.goalFindMany).not.toHaveBeenCalled()
  })

  it('POST requires write access and validates ids', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const denied = await muteStepRoute(request('POST', { goalId: 'g', stepId: 's' }), params())
    expect(denied.status).toBe(403)

    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    const invalid = await muteStepRoute(request('POST', { goalId: '', stepId: 's' }), params())
    expect(invalid.status).toBe(400)
    expect(muteLib.saveScheduleMutes).not.toHaveBeenCalled()
  })

  it('POST mutes a step with clamped hours', async () => {
    const response = await muteStepRoute(
      request('POST', { goalId: 'goal-1', stepId: 'step-1', hours: 5000 }),
      params()
    )
    expect(response.status).toBe(201)
    const [owner, agentId, entries, now] = muteLib.saveScheduleMutes.mock.calls[0]
    expect(owner).toBe('user-1')
    expect(agentId).toBe('agent-1')
    expect(entries[0].goalId).toBe('goal-1')
    expect(entries[0].stepId).toBe('step-1')
    const until = new Date(entries[0].until).getTime()
    expect(until - now.getTime()).toBe(720 * 3_600_000)
    const body = await response.json()
    expect(body.muted).toEqual(expect.objectContaining({ goalId: 'goal-1', stepId: 'step-1', hours: 720 }))
  })

  it('DELETE removes a mute and reports 404 when absent', async () => {
    const response = await removeMuteRoute(
      request('DELETE', { goalId: 'goal-1', stepId: 'step-1' }),
      params()
    )
    expect(response.status).toBe(200)
    expect(muteLib.removeScheduleMute).toHaveBeenCalledWith('user-1', 'agent-1', {
      goalId: 'goal-1',
      stepId: 'step-1',
    })

    muteLib.removeScheduleMute.mockResolvedValue(false)
    const missing = await removeMuteRoute(
      request('DELETE', { goalId: 'goal-1', stepId: 'step-1' }),
      params()
    )
    expect(missing.status).toBe(404)
  })
})
