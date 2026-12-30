import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({ requireAgentWriteAccess: vi.fn() }))
const personalAgent = vi.hoisted(() => ({ buildPersonalBrief: vi.fn() }))
const personalInbox = vi.hoisted(() => ({ upsertInboxItem: vi.fn() }))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-agent', () => personalAgent)
vi.mock('@/lib/personal-inbox', () => personalInbox)

import { POST } from '@/app/api/agents/[id]/personal/briefings/route'

const now = new Date('2026-12-30T09:00:00.000Z')

function request(path = '/api/agents/agent-1/personal/briefings') {
  return new NextRequest(`http://localhost${path}`, { method: 'POST' })
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal briefing delivery route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    personalAgent.buildPersonalBrief.mockResolvedValue({
      agentId: 'agent-1',
      generatedAt: now.toISOString(),
      windowHours: 24,
      counts: { overdueTasks: 1, pendingApprovals: 0, inboxItems: 4, activeGoals: 2 },
      attention: [],
      nextActions: ['先处理逾期任务', '接受上午专注块'],
    })
    personalInbox.upsertInboxItem.mockResolvedValue({
      id: 'inbox-briefing',
      externalId: 'briefing:2026-12-30',
    })
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await POST(request(), params())
    expect(response.status).toBe(401)
    expect(personalAgent.buildPersonalBrief).not.toHaveBeenCalled()
  })

  it('rejects without agent write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await POST(request(), params())
    expect(response.status).toBe(403)
    expect(personalInbox.upsertInboxItem).not.toHaveBeenCalled()
  })

  it('clamps the window and stores a deterministic briefing snapshot', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(now)
    try {
      const response = await POST(request('/api/agents/agent-1/personal/briefings?windowHours=999'), params())
      expect(response.status).toBe(201)
      expect(personalAgent.buildPersonalBrief).toHaveBeenCalledWith('agent-1', {
        now: expect.any(Date),
        windowHours: 72,
      })
      expect(personalInbox.upsertInboxItem).toHaveBeenCalledWith(expect.objectContaining({
        agentId: 'agent-1',
        source: 'manual',
        externalId: 'briefing:2026-12-30',
        kind: 'task',
        priority: 'high',
        summary: '先处理逾期任务；接受上午专注块',
        metadata: expect.objectContaining({ type: 'personal_briefing', windowHours: 72 }),
      }))
      await expect(response.json()).resolves.toEqual(expect.objectContaining({
        item: expect.objectContaining({ id: 'inbox-briefing' }),
      }))
    } finally {
      vi.useRealTimers()
    }
  })
})
