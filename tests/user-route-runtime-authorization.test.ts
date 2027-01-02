import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionMock = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccessMock = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
vi.mock('@/lib/session-guard', () => sessionMock)
vi.mock('@/lib/agent-access', () => agentAccessMock)
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
  createNamedLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}))
vi.mock('@/lib/personal-goals', () => ({
  createPersonalGoal: vi.fn(),
  GOAL_AUTONOMY_LEVELS: ['confirm'],
  listPersonalGoals: vi.fn(),
}))
vi.mock('@/lib/personal-actions', () => ({ executePersonalAction: vi.fn() }))
vi.mock('@/lib/payments', () => ({ listUserPaymentRecords: vi.fn() }))
vi.mock('@/lib/evolution/orchestrator', () => ({ createEvolutionRun: vi.fn() }))
vi.mock('@/lib/evolution/run-executor', () => ({ executeEvolutionRun: vi.fn() }))
vi.mock('@/lib/evolution/types', () => ({ parseEvolutionBudget: vi.fn() }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: vi.fn() }))
vi.mock('@/lib/db', () => ({
  db: {
    evolutionRun: { findMany: vi.fn() },
    personalGoal: { findFirst: vi.fn() },
    auditLog: { create: vi.fn() },
  },
}))

const params = { params: Promise.resolve({ id: 'agent-1' }) }

describe('user-scoped routes runtime authorization', () => {
  beforeEach(() => vi.clearAllMocks())

  it('returns 401 for anonymous requests', async () => {
    sessionMock.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const goals = await import('@/app/api/agents/[id]/personal/goals/route')
    const payments = await import('@/app/api/billing/payments/route')
    const runs = await import('@/app/api/agents/[id]/evolution-runs/route')

    expect((await goals.GET(new NextRequest('http://localhost/api/agents/agent-1/personal/goals'), params)).status).toBe(401)
    expect((await payments.GET(new NextRequest('http://localhost/api/billing/payments'))).status).toBe(401)
    expect((await runs.GET(new NextRequest('http://localhost/api/agents/agent-1/evolution-runs'), params)).status).toBe(401)
  })

  it('hides agent resources from users without access', async () => {
    sessionMock.requireSession.mockResolvedValue({
      ok: true,
      userId: 'user-1',
      username: 'alice',
      role: 'user',
    })
    agentAccessMock.requireAgentAccess.mockResolvedValue(false)
    agentAccessMock.requireAgentWriteAccess.mockResolvedValue(false)

    const goals = await import('@/app/api/agents/[id]/personal/goals/route')
    const runs = await import('@/app/api/agents/[id]/evolution-runs/route')

    expect((await goals.GET(new NextRequest('http://localhost/api/agents/agent-1/personal/goals'), params)).status).toBe(404)
    expect((await runs.GET(new NextRequest('http://localhost/api/agents/agent-1/evolution-runs'), params)).status).toBe(404)

    const write = await goals.POST(
      new NextRequest('http://localhost/api/agents/agent-1/personal/goals', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'x' }),
      }),
      params,
    )
    expect(write.status).toBe(403)
  })
})
