import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const rules = vi.hoisted(() => ({
  applyScheduleRules: vi.fn(),
}))
const prefDb = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/personal-schedule-rules', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/personal-schedule-rules')>()
  return {
    ...actual,
    applyScheduleRules: rules.applyScheduleRules,
  }
})
vi.mock('@/lib/db', () => ({
  db: { userPreference: prefDb },
}))

import { GET, PUT } from '@/app/api/agents/[id]/personal/schedule/rules/route'
import { POST as applyRoute } from '@/app/api/agents/[id]/personal/schedule/rules/apply/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal schedule rules routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    prefDb.findUnique.mockResolvedValue(null)
    prefDb.upsert.mockResolvedValue({})
    rules.applyScheduleRules.mockResolvedValue({
      scanned: 3, accepted: 1, reused: 0, snoozed: 1, skipped: 0, skippedForQuietHours: false,
    })
  })

  it('GET rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await GET(
      request('/api/agents/agent-1/personal/schedule/rules'),
      params()
    )
    expect(response.status).toBe(401)
  })

  it('GET returns normalized defaults', async () => {
    const response = await GET(
      request('/api/agents/agent-1/personal/schedule/rules'),
      params()
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      config: {
        enabled: false,
        autoAccept: false,
        minPriority: 'high',
        maxPerRun: 2,
        snoozeLowPriority: false,
        snoozeHours: 24,
      },
    })
  })

  it('PUT requires write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await PUT(
      request('/api/agents/agent-1/personal/schedule/rules', {
        method: 'PUT',
        body: JSON.stringify({ enabled: true }),
      }),
      params()
    )
    expect(response.status).toBe(403)
    expect(prefDb.upsert).not.toHaveBeenCalled()
  })

  it('PUT rejects non-object bodies', async () => {
    const response = await PUT(
      request('/api/agents/agent-1/personal/schedule/rules', {
        method: 'PUT',
        body: '[]',
      }),
      params()
    )
    expect(response.status).toBe(400)
  })

  it('PUT persists normalized rules for the current user', async () => {
    const response = await PUT(
      request('/api/agents/agent-1/personal/schedule/rules', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: true,
          autoAccept: true,
          minPriority: 'medium',
          maxPerRun: 50,
          snoozeLowPriority: true,
          snoozeHours: 9999,
        }),
      }),
      params()
    )
    expect(response.status).toBe(200)
    expect(prefDb.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_key: { userId: 'user-1', key: 'personal.scheduleRules' } },
    }))
    const stored = JSON.parse(prefDb.upsert.mock.calls[0][0].create.value)
    expect(stored).toEqual({
      enabled: true,
      autoAccept: true,
      minPriority: 'medium',
      maxPerRun: 10,
      snoozeLowPriority: true,
      snoozeHours: 720,
    })
  })

  it('apply route forces rule execution and returns the result', async () => {
    const response = await applyRoute(
      request('/api/agents/agent-1/personal/schedule/rules/apply', { method: 'POST' }),
      params()
    )
    expect(response.status).toBe(200)
    expect(agentAccess.requireAgentWriteAccess).toHaveBeenCalled()
    expect(rules.applyScheduleRules).toHaveBeenCalledWith('agent-1', expect.any(Date), { force: true })
    expect(await response.json()).toEqual({
      scanned: 3, accepted: 1, reused: 0, snoozed: 1, skipped: 0, skippedForQuietHours: false,
    })
  })

  it('apply route requires write access', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await applyRoute(
      request('/api/agents/agent-1/personal/schedule/rules/apply', { method: 'POST' }),
      params()
    )
    expect(response.status).toBe(403)
    expect(rules.applyScheduleRules).not.toHaveBeenCalled()
  })
})
