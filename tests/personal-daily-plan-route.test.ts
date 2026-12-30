import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const dailyPlan = vi.hoisted(() => ({ pushDailyPlanForAgent: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-daily-plan', () => dailyPlan)

import { POST as deliverDailyPlan } from '@/app/api/agents/[id]/personal/daily-plan/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal daily plan route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    dailyPlan.pushDailyPlanForAgent.mockResolvedValue({ delivered: true, itemId: 'item-1' })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await deliverDailyPlan(
      request('/api/agents/agent-1/personal/daily-plan', { method: 'POST' }),
      params()
    )
    expect(response.status).toBe(401)
    expect(dailyPlan.pushDailyPlanForAgent).not.toHaveBeenCalled()
  })

  it('requires agent write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await deliverDailyPlan(
      request('/api/agents/agent-1/personal/daily-plan', { method: 'POST' }),
      params()
    )
    expect(response.status).toBe(403)
    expect(dailyPlan.pushDailyPlanForAgent).not.toHaveBeenCalled()
  })

  it('forces delivery scoped to the requested agent and returns 201', async () => {
    const response = await deliverDailyPlan(
      request('/api/agents/agent-1/personal/daily-plan', { method: 'POST' }),
      params()
    )
    expect(response.status).toBe(201)
    expect(agentAccess.requireAgentWriteAccess).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      userId: 'user-1',
    }))
    expect(dailyPlan.pushDailyPlanForAgent).toHaveBeenCalledWith(
      'agent-1',
      expect.any(Date),
      true
    )
  })

  it('returns 200 when delivery was not performed', async () => {
    dailyPlan.pushDailyPlanForAgent.mockResolvedValue({ delivered: false, reason: 'outside_window' })
    const response = await deliverDailyPlan(
      request('/api/agents/agent-1/personal/daily-plan', { method: 'POST' }),
      params()
    )
    expect(response.status).toBe(200)
  })
})
