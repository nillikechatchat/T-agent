import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const dailyPlan = vi.hoisted(() => ({ pushDailyPlanForAgent: vi.fn() }))
const inboxDb = vi.hoisted(() => ({ findUnique: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-daily-plan', () => dailyPlan)
vi.mock('@/lib/db', () => ({
  db: { personalInboxItem: { findUnique: inboxDb.findUnique } },
}))

import {
  GET as getTodayPlan,
  POST as deliverDailyPlan,
} from '@/app/api/agents/[id]/personal/daily-plan/route'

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
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    dailyPlan.pushDailyPlanForAgent.mockResolvedValue({ delivered: true, itemId: 'item-1' })
    inboxDb.findUnique.mockResolvedValue(null)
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

  it('GET requires read access and returns null when no plan exists today', async () => {
    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const denied = await getTodayPlan(
      request('/api/agents/agent-1/personal/daily-plan'),
      params()
    )
    expect(denied.status).toBe(404)

    agentAccess.requireAgentAccess.mockResolvedValue(true)
    const response = await getTodayPlan(
      request('/api/agents/agent-1/personal/daily-plan'),
      params()
    )
    expect(response.status).toBe(200)
    const body = await response.json()
    expect(body.plan).toBeNull()
    expect(body.dateKey).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(inboxDb.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        agentId_source_externalId: expect.objectContaining({
          agentId: 'agent-1',
          source: 'manual',
        }),
      },
    }))
  })

  it('GET returns today plan status and feedback', async () => {
    inboxDb.findUnique.mockResolvedValue({
      id: 'item-1',
      status: 'done',
      priority: 'high',
      metadata: JSON.stringify({
        type: 'daily_plan',
        dateKey: '2026-12-30',
        dailyPlanFeedback: { action: 'done', note: '很好' },
      }),
    })
    const response = await getTodayPlan(
      request('/api/agents/agent-1/personal/daily-plan'),
      params()
    )
    const body = await response.json()
    expect(body.plan).toEqual({
      id: 'item-1',
      status: 'done',
      priority: 'high',
      planConfidence: null,
      preferenceSignals: [],
      clarification: null,
      feedback: { action: 'done', note: '很好' },
    })
  })

  it('GET exposes plan confidence, preference signals and clarification', async () => {
    inboxDb.findUnique.mockResolvedValue({
      id: 'item-2',
      status: 'unread',
      priority: 'medium',
      metadata: JSON.stringify({
        type: 'daily_plan',
        dateKey: '2026-12-30',
        planConfidence: 69,
        preferenceSignals: [{
          id: 'density:standard',
          kind: 'plan_density',
          label: '计划密度',
          status: 'positive',
          confidence: 69,
          sampleSize: 8,
          statement: '最近「标准」计划完成率 75%（3/4）',
          extra: 'ignored',
        }],
        clarification: {
          id: 'density:standard',
          signalId: 'density:standard',
          question: '是否希望把「标准」设为默认密度？',
          reason: '最近「标准」计划完成率 75%（3/4）（置信度 69%）',
          confidence: 69,
        },
      }),
    })
    const response = await getTodayPlan(
      request('/api/agents/agent-1/personal/daily-plan'),
      params()
    )
    const body = await response.json()
    expect(body.plan).toEqual({
      id: 'item-2',
      status: 'unread',
      priority: 'medium',
      planConfidence: 69,
      preferenceSignals: [{
        id: 'density:standard',
        kind: 'plan_density',
        label: '计划密度',
        status: 'positive',
        confidence: 69,
        sampleSize: 8,
        statement: '最近「标准」计划完成率 75%（3/4）',
      }],
      clarification: {
        id: 'density:standard',
        signalId: 'density:standard',
        question: '是否希望把「标准」设为默认密度？',
        reason: '最近「标准」计划完成率 75%（3/4）（置信度 69%）',
        confidence: 69,
      },
      feedback: null,
    })
  })
})
