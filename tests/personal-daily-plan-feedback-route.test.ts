import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const feedback = vi.hoisted(() => ({ submitDailyPlanFeedback: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-daily-plan-feedback', () => feedback)

import { POST as submitFeedback } from '@/app/api/agents/[id]/personal/daily-plan/feedback/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal daily plan feedback route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    feedback.submitDailyPlanFeedback.mockResolvedValue({
      ok: true,
      item: { id: 'item-1', status: 'done', metadata: '{}' },
    })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await submitFeedback(
      request('/api/agents/agent-1/personal/daily-plan/feedback', {
        method: 'POST',
        body: JSON.stringify({ dateKey: '2026-12-30', action: 'done' }),
      }),
      params()
    )
    expect(response.status).toBe(401)
    expect(feedback.submitDailyPlanFeedback).not.toHaveBeenCalled()
  })

  it('requires agent write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await submitFeedback(
      request('/api/agents/agent-1/personal/daily-plan/feedback', {
        method: 'POST',
        body: JSON.stringify({ dateKey: '2026-12-30', action: 'done' }),
      }),
      params()
    )
    expect(response.status).toBe(403)
    expect(feedback.submitDailyPlanFeedback).not.toHaveBeenCalled()
  })

  it('rejects non-object bodies', async () => {
    const response = await submitFeedback(
      request('/api/agents/agent-1/personal/daily-plan/feedback', {
        method: 'POST',
        body: 'null',
      }),
      params()
    )
    expect(response.status).toBe(400)
  })

  it('returns 400 on invalid action', async () => {
    feedback.submitDailyPlanFeedback.mockResolvedValue({ ok: false, reason: 'invalid' })
    const response = await submitFeedback(
      request('/api/agents/agent-1/personal/daily-plan/feedback', {
        method: 'POST',
        body: JSON.stringify({ dateKey: '2026-12-30', action: 'later' }),
      }),
      params()
    )
    expect(response.status).toBe(400)
    expect(feedback.submitDailyPlanFeedback).toHaveBeenCalledWith('agent-1', {
      dateKey: '2026-12-30',
      action: 'later',
      note: '',
    })
  })

  it('returns 404 when the daily plan item does not exist', async () => {
    feedback.submitDailyPlanFeedback.mockResolvedValue({ ok: false, reason: 'not_found' })
    const response = await submitFeedback(
      request('/api/agents/agent-1/personal/daily-plan/feedback', {
        method: 'POST',
        body: JSON.stringify({ dateKey: '2026-12-30', action: 'skip' }),
      }),
      params()
    )
    expect(response.status).toBe(404)
  })

  it('submits feedback with note and returns the updated item', async () => {
    const response = await submitFeedback(
      request('/api/agents/agent-1/personal/daily-plan/feedback', {
        method: 'POST',
        body: JSON.stringify({ dateKey: '2026-12-30', action: 'done', note: '不错' }),
      }),
      params()
    )
    expect(response.status).toBe(200)
    expect(feedback.submitDailyPlanFeedback).toHaveBeenCalledWith('agent-1', {
      dateKey: '2026-12-30',
      action: 'done',
      note: '不错',
    })
    expect(await response.json()).toEqual({
      item: { id: 'item-1', status: 'done', metadata: '{}' },
    })
  })
})
