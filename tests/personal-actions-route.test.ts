import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentAccess: vi.fn() }))
const actionsLib = vi.hoisted(() => ({ buildPersonalActions: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-actions', () => actionsLib)

import { GET } from '@/app/api/agents/[id]/personal/actions/route'

function request() {
  return new NextRequest('http://localhost/api/agents/agent-1/personal/actions')
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal next actions route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    actionsLib.buildPersonalActions.mockResolvedValue({
      agentId: 'agent-1',
      generatedAt: '2026-12-30T09:00:00.000Z',
      actions: [{
        id: 'daily-plan:2026-12-30',
        kind: 'daily_plan',
        title: '投递今日计划',
        detail: '今天还没有每日计划',
        priority: 'high',
        method: 'POST',
        endpoint: '/api/agents/agent-1/personal/daily-plan',
        body: {},
      }],
    })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await GET(request(), params())
    expect(response.status).toBe(401)
    expect(actionsLib.buildPersonalActions).not.toHaveBeenCalled()
  })

  it('returns 404 without agent read access', async () => {
    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const response = await GET(request(), params())
    expect(response.status).toBe(404)
    expect(actionsLib.buildPersonalActions).not.toHaveBeenCalled()
  })

  it('returns derived actions for the agent', async () => {
    const response = await GET(request(), params())
    expect(response.status).toBe(200)
    expect(actionsLib.buildPersonalActions).toHaveBeenCalledWith('agent-1')
    await expect(response.json()).resolves.toEqual(expect.objectContaining({
      agentId: 'agent-1',
      actions: [expect.objectContaining({ kind: 'daily_plan', method: 'POST' })],
    }))
  })
})
