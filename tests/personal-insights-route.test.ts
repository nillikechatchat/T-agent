import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentAccess: vi.fn() }))
const insightsLib = vi.hoisted(() => ({ buildPersonalInsights: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-insights', () => insightsLib)

import { GET } from '@/app/api/agents/[id]/personal/insights/route'

function request(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal insights route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    insightsLib.buildPersonalInsights.mockResolvedValue({
      agentId: 'agent-1',
      generatedAt: '2026-12-30T09:00:00.000Z',
      windowDays: 14,
      dailyPlan: { delivered: 0, done: 0, skipped: 0, completionRate: 0, trend: [], adaptations: [] },
      inbox: { total: 0, pending: 0, done: 0, archived: 0, convertedToTasks: 0 },
      goals: { active: 0, stepsCompleted: 0 },
      schedule: { acceptedBlocks: 0, activeMutes: 0 },
      flywheel: { pendingCandidates: 0, byCategory: [] },
      insights: [],
    })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await GET(request('/api/agents/agent-1/personal/insights'), params())
    expect(response.status).toBe(401)
    expect(insightsLib.buildPersonalInsights).not.toHaveBeenCalled()
  })

  it('returns 404 without agent read access', async () => {
    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const response = await GET(request('/api/agents/agent-1/personal/insights'), params())
    expect(response.status).toBe(404)
    expect(insightsLib.buildPersonalInsights).not.toHaveBeenCalled()
  })

  it('uses the default 14 day window', async () => {
    const response = await GET(request('/api/agents/agent-1/personal/insights'), params())
    expect(response.status).toBe(200)
    expect(insightsLib.buildPersonalInsights).toHaveBeenCalledWith('agent-1', { windowDays: 14 })
  })

  it('clamps the requested window between 1 and 90 days', async () => {
    await GET(request('/api/agents/agent-1/personal/insights?days=500'), params())
    expect(insightsLib.buildPersonalInsights).toHaveBeenLastCalledWith('agent-1', { windowDays: 90 })

    await GET(request('/api/agents/agent-1/personal/insights?days=0'), params())
    expect(insightsLib.buildPersonalInsights).toHaveBeenLastCalledWith('agent-1', { windowDays: 1 })

    await GET(request('/api/agents/agent-1/personal/insights?days=abc'), params())
    expect(insightsLib.buildPersonalInsights).toHaveBeenLastCalledWith('agent-1', { windowDays: 14 })
  })
})
