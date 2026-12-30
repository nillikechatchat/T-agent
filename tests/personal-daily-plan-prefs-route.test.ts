import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const prefDb = vi.hoisted(() => ({
  findUnique: vi.fn(),
  upsert: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/db', () => ({
  db: { userPreference: prefDb },
}))

import { GET, PUT } from '@/app/api/agents/[id]/personal/daily-plan/prefs/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal daily plan prefs route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    prefDb.findUnique.mockResolvedValue(null)
    prefDb.upsert.mockResolvedValue({})
  })

  it('rejects anonymous requests', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const response = await GET(
      request('/api/agents/agent-1/personal/daily-plan/prefs'),
      params()
    )
    expect(response.status).toBe(401)
  })

  it('returns defaults when no preference is stored', async () => {
    const response = await GET(
      request('/api/agents/agent-1/personal/daily-plan/prefs'),
      params()
    )
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      config: {
        enabled: true,
        start: '07:30',
        end: '11:00',
        focusMinutes: 50,
        density: 'standard',
      },
    })
    expect(agentAccess.requireAgentAccess).toHaveBeenCalledWith('agent-1', expect.objectContaining({
      userId: 'user-1',
    }))
  })

  it('normalizes stored preferences before returning them', async () => {
    prefDb.findUnique.mockResolvedValue({
      value: JSON.stringify({ enabled: false, start: '08:00', end: '10:00', focusMinutes: 500, density: 'bogus' }),
    })
    const response = await GET(
      request('/api/agents/agent-1/personal/daily-plan/prefs'),
      params()
    )
    const body = await response.json()
    expect(body.config).toEqual({
      enabled: false,
      start: '08:00',
      end: '10:00',
      focusMinutes: 90,
      density: 'standard',
    })
  })

  it('requires write access to update preferences', async () => {
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const response = await PUT(
      request('/api/agents/agent-1/personal/daily-plan/prefs', {
        method: 'PUT',
        body: JSON.stringify({ enabled: false }),
      }),
      params()
    )
    expect(response.status).toBe(403)
    expect(prefDb.upsert).not.toHaveBeenCalled()
  })

  it('rejects non-object bodies', async () => {
    const response = await PUT(
      request('/api/agents/agent-1/personal/daily-plan/prefs', {
        method: 'PUT',
        body: '[]',
      }),
      params()
    )
    expect(response.status).toBe(400)
    expect(prefDb.upsert).not.toHaveBeenCalled()
  })

  it('persists normalized preferences for the current user', async () => {
    const response = await PUT(
      request('/api/agents/agent-1/personal/daily-plan/prefs', {
        method: 'PUT',
        body: JSON.stringify({
          enabled: true,
          start: '08:15',
          end: '10:45',
          focusMinutes: 40,
          density: 'detailed',
        }),
      }),
      params()
    )
    expect(response.status).toBe(200)
    const saved = JSON.stringify({
      enabled: true,
      start: '08:15',
      end: '10:45',
      focusMinutes: 40,
      density: 'detailed',
    })
    expect(prefDb.upsert).toHaveBeenCalledWith({
      where: { userId_key: { userId: 'user-1', key: 'personal.dailyPlan' } },
      create: { userId: 'user-1', key: 'personal.dailyPlan', value: saved },
      update: { value: saved },
    })
    expect(await response.json()).toEqual({
      config: {
        enabled: true,
        start: '08:15',
        end: '10:45',
        focusMinutes: 40,
        density: 'detailed',
      },
    })
  })
})
