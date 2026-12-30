import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentAccess: vi.fn() }))
const personalSchedule = vi.hoisted(() => ({ buildPersonalSchedule: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-schedule', () => personalSchedule)

import { GET as getSchedule } from '@/app/api/agents/[id]/personal/schedule/route'

function request(path: string) {
  return new NextRequest(`http://localhost${path}`)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal schedule route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    personalSchedule.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      blocks: [],
      unscheduled: [],
      totals: { busyMinutes: 0, focusMinutes: 0, scheduledItems: 0, unscheduledItems: 0 },
      notes: [],
    })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await getSchedule(request('/api/agents/agent-1/personal/schedule'), params())
    expect(response.status).toBe(401)
    expect(personalSchedule.buildPersonalSchedule).not.toHaveBeenCalled()
  })

  it('hides agents the user cannot access', async () => {
    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const response = await getSchedule(request('/api/agents/agent-1/personal/schedule'), params())
    expect(response.status).toBe(404)
    expect(personalSchedule.buildPersonalSchedule).not.toHaveBeenCalled()
  })

  it('passes bounded numeric options to the planner', async () => {
    const response = await getSchedule(
      request('/api/agents/agent-1/personal/schedule?days=3&focusMinutes=25&workStartHour=8&workEndHour=16'),
      params()
    )
    expect(response.status).toBe(200)
    expect(personalSchedule.buildPersonalSchedule).toHaveBeenCalledWith('agent-1', {
      days: 3,
      focusMinutes: 25,
      workStartHour: 8,
      workEndHour: 16,
    })
  })

  it('falls back to defaults for invalid numeric options', async () => {
    await getSchedule(request('/api/agents/agent-1/personal/schedule?days=abc&focusMinutes=x'), params())
    expect(personalSchedule.buildPersonalSchedule).toHaveBeenCalledWith('agent-1', {
      days: 5,
      focusMinutes: 50,
      workStartHour: 9,
      workEndHour: 18,
    })
  })
})
