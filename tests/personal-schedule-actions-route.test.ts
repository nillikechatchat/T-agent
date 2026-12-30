import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const personalSchedule = vi.hoisted(() => ({
  acceptScheduleBlock: vi.fn(),
  buildPersonalSchedule: vi.fn(),
  buildScheduleIcal: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-schedule', () => personalSchedule)

import { POST as acceptBlock } from '@/app/api/agents/[id]/personal/schedule/accept/route'
import { GET as getIcal } from '@/app/api/agents/[id]/personal/schedule/ical/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal schedule accept and export routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    personalSchedule.acceptScheduleBlock.mockResolvedValue({
      ok: true, reused: false, task: { id: 'task-1' },
    })
    personalSchedule.buildPersonalSchedule.mockResolvedValue({
      agentId: 'agent-1',
      generatedAt: '2026-12-30T00:00:00.000Z',
      blocks: [],
      notes: [],
    })
    personalSchedule.buildScheduleIcal.mockReturnValue('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n')
  })

  it('rejects anonymous accept requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await acceptBlock(request('/api/agents/agent-1/personal/schedule/accept', {
      method: 'POST', body: JSON.stringify({}),
    }), params())
    expect(response.status).toBe(401)
    expect(personalSchedule.acceptScheduleBlock).not.toHaveBeenCalled()
  })

  it('requires write access and a full block payload', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const forbidden = await acceptBlock(request('/api/agents/agent-1/personal/schedule/accept', {
      method: 'POST', body: JSON.stringify({
        goalId: 'goal-1', stepId: 'step-1', startAt: '2026-12-31T09:00:00.000Z', endAt: '2026-12-31T09:50:00.000Z',
      }),
    }), params())
    expect(forbidden.status).toBe(403)

    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    const missing = await acceptBlock(request('/api/agents/agent-1/personal/schedule/accept', {
      method: 'POST', body: JSON.stringify({ goalId: 'goal-1' }),
    }), params())
    expect(missing.status).toBe(400)
    expect(personalSchedule.acceptScheduleBlock).not.toHaveBeenCalled()
  })

  it.each([
    ['invalid', 400],
    ['past', 400],
    ['not_found', 404],
    ['closed', 409],
    ['calendar_conflict', 409],
  ] as const)('maps accept failure %s to %s', async (reason, status) => {
    personalSchedule.acceptScheduleBlock.mockResolvedValue({ ok: false, reason })
    const response = await acceptBlock(request('/api/agents/agent-1/personal/schedule/accept', {
      method: 'POST',
      body: JSON.stringify({
        goalId: 'goal-1',
        stepId: 'step-1',
        startAt: '2026-12-31T09:00:00.000Z',
        endAt: '2026-12-31T09:50:00.000Z',
      }),
    }), params())
    expect(response.status).toBe(status)
  })

  it('returns 201 or 200 depending on reuse', async () => {
    const payload = {
      goalId: 'goal-1',
      stepId: 'step-1',
      startAt: '2026-12-31T09:00:00.000Z',
      endAt: '2026-12-31T09:50:00.000Z',
    }
    const created = await acceptBlock(request('/api/agents/agent-1/personal/schedule/accept', {
      method: 'POST', body: JSON.stringify(payload),
    }), params())
    expect(created.status).toBe(201)
    expect(personalSchedule.acceptScheduleBlock).toHaveBeenCalledWith('agent-1', payload)

    personalSchedule.acceptScheduleBlock.mockResolvedValue({
      ok: true, reused: true, task: { id: 'task-1' },
    })
    const reused = await acceptBlock(request('/api/agents/agent-1/personal/schedule/accept', {
      method: 'POST', body: JSON.stringify(payload),
    }), params())
    expect(reused.status).toBe(200)
  })

  it('exports iCalendar with attachment headers and scoped access', async () => {
    const response = await getIcal(request('/api/agents/agent-1/personal/schedule/ical?days=3&focusMinutes=25'), params())
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/calendar')
    expect(response.headers.get('content-disposition')).toContain('tagent-schedule.ics')
    expect(await response.text()).toContain('BEGIN:VCALENDAR')
    expect(personalSchedule.buildPersonalSchedule).toHaveBeenCalledWith('agent-1', {
      days: 3,
      focusMinutes: 25,
    })

    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const hidden = await getIcal(request('/api/agents/agent-1/personal/schedule/ical'), params())
    expect(hidden.status).toBe(404)
  })
})
