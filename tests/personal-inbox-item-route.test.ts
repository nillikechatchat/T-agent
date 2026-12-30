import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const inbox = vi.hoisted(() => ({ updateInboxItem: vi.fn() }))
const dailyFeedback = vi.hoisted(() => ({ recordDailyPlanFeedbackFromStatus: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-inbox', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/personal-inbox')>()
  return { ...actual, updateInboxItem: inbox.updateInboxItem }
})
vi.mock('@/lib/personal-daily-plan-feedback', () => dailyFeedback)

import { PATCH as patchInboxItem } from '@/app/api/agents/[id]/personal/inbox/[itemId]/route'

function request(body: unknown) {
  return new NextRequest('http://localhost/api/agents/agent-1/personal/inbox/item-1', {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1', itemId: 'item-1' }) }
}

describe('personal inbox item route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    inbox.updateInboxItem.mockResolvedValue({
      id: 'item-1',
      status: 'done',
      priority: 'high',
      metadata: JSON.stringify({ type: 'daily_plan', dateKey: '2026-12-30' }),
    })
    dailyFeedback.recordDailyPlanFeedbackFromStatus.mockResolvedValue(true)
  })

  it('links daily plan completion to the RSI flywheel', async () => {
    const response = await patchInboxItem(request({ status: 'done' }), params())

    expect(response.status).toBe(200)
    expect(inbox.updateInboxItem).toHaveBeenCalledWith('agent-1', 'item-1', {
      status: 'done',
      priority: undefined,
      snoozeHours: undefined,
    })
    expect(dailyFeedback.recordDailyPlanFeedbackFromStatus).toHaveBeenCalledWith(
      'agent-1',
      { id: 'item-1', metadata: expect.stringContaining('daily_plan'), priority: 'high' },
      'done'
    )
  })

  it('does not record feedback when status is unchanged or request only changes priority', async () => {
    const response = await patchInboxItem(request({ priority: 'low' }), params())
    expect(response.status).toBe(200)
    expect(dailyFeedback.recordDailyPlanFeedbackFromStatus).not.toHaveBeenCalled()
  })

  it('returns 404 when the item is missing', async () => {
    inbox.updateInboxItem.mockResolvedValue(null)
    const response = await patchInboxItem(request({ status: 'done' }), params())
    expect(response.status).toBe(404)
    expect(dailyFeedback.recordDailyPlanFeedbackFromStatus).not.toHaveBeenCalled()
  })
})
