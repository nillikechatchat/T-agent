import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const sessionGuard = vi.hoisted(() => ({ requireSession: vi.fn() }))
const agentAccess = vi.hoisted(() => ({
  requireAgentAccess: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
}))
const mocks = vi.hoisted(() => ({
  prefFindUnique: vi.fn(),
  prefUpsert: vi.fn(),
  agentFindUnique: vi.fn(),
  inboxFindMany: vi.fn(),
  inboxUpdate: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => sessionGuard)
vi.mock('@/lib/agent-access', () => agentAccess)
vi.mock('@/lib/db', () => ({
  db: {
    userPreference: {
      findUnique: mocks.prefFindUnique,
      upsert: mocks.prefUpsert,
    },
    agent: { findUnique: mocks.agentFindUnique },
    personalInboxItem: {
      findMany: mocks.inboxFindMany,
      update: mocks.inboxUpdate,
    },
  },
}))

import {
  GET as getRules,
  PUT as putRules,
} from '@/app/api/agents/[id]/personal/inbox/rules/route'
import { POST as applyRules } from '@/app/api/agents/[id]/personal/inbox/rules/apply/route'

function request(path: string, init?: ConstructorParameters<typeof NextRequest>[1]) {
  return new NextRequest(`http://localhost${path}`, init)
}

function params() {
  return { params: Promise.resolve({ id: 'agent-1' }) }
}

describe('personal triage rules routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionGuard.requireSession.mockResolvedValue({ ok: true, userId: 'user-1' })
    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(true)
    mocks.prefFindUnique.mockResolvedValue({
      value: JSON.stringify({
        enabled: true,
        rules: [{ id: 'rule-1', source: 'email', priority: 'low', action: 'archive', snoozeHours: 24 }],
      }),
    })
    mocks.prefUpsert.mockResolvedValue({ id: 'pref-1' })
    mocks.agentFindUnique.mockResolvedValue({ createdBy: 'user-1' })
    mocks.inboxFindMany.mockResolvedValue([])
    mocks.inboxUpdate.mockResolvedValue({ id: 'inbox-1' })
  })

  it('rejects anonymous reads and writes', async () => {
    sessionGuard.requireSession.mockResolvedValue({
      ok: false,
      response: new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 }),
    })
    const getResponse = await getRules(request('/api/agents/agent-1/personal/inbox/rules'), params())
    const putResponse = await putRules(request('/api/agents/agent-1/personal/inbox/rules', {
      method: 'PUT', body: '{}',
    }), params())
    expect(getResponse.status).toBe(401)
    expect(putResponse.status).toBe(401)
    expect(mocks.prefFindUnique).not.toHaveBeenCalled()
  })

  it('hides rules from users without agent access and rejects read-only writes', async () => {
    agentAccess.requireAgentAccess.mockResolvedValue(false)
    const hidden = await getRules(request('/api/agents/agent-1/personal/inbox/rules'), params())
    expect(hidden.status).toBe(404)

    agentAccess.requireAgentAccess.mockResolvedValue(true)
    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const forbidden = await putRules(request('/api/agents/agent-1/personal/inbox/rules', {
      method: 'PUT', body: JSON.stringify({ enabled: true, rules: [] }),
    }), params())
    expect(forbidden.status).toBe(403)
    expect(mocks.prefUpsert).not.toHaveBeenCalled()
  })

  it('reads and persists normalized rules for the session user', async () => {
    const getResponse = await getRules(request('/api/agents/agent-1/personal/inbox/rules'), params())
    expect(getResponse.status).toBe(200)
    expect(mocks.prefFindUnique).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_key: { userId: 'user-1', key: 'personal.triageRules' } },
    }))

    const putResponse = await putRules(request('/api/agents/agent-1/personal/inbox/rules', {
      method: 'PUT',
      body: JSON.stringify({
        enabled: true,
        rules: [
          { id: 'r1', source: 'matrix', priority: '', action: 'snooze', snoozeHours: 12 },
          { source: '', priority: '', action: 'archive' },
        ],
      }),
    }), params())
    expect(putResponse.status).toBe(200)
    const body = await putResponse.json() as { config: { rules: Array<{ id: string; action: string }> } }
    expect(body.config.rules).toHaveLength(1)
    expect(body.config.rules[0].action).toBe('snooze')
    expect(mocks.prefUpsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId_key: { userId: 'user-1', key: 'personal.triageRules' } },
      create: expect.objectContaining({ userId: 'user-1', key: 'personal.triageRules' }),
    }))
  })

  it('applies rules through the write-protected apply route', async () => {
    mocks.inboxFindMany.mockResolvedValue([
      { id: 'inbox-1', source: 'email', priority: 'low', status: 'unread', metadata: '{}' },
    ])
    const response = await applyRules(request('/api/agents/agent-1/personal/inbox/rules/apply', {
      method: 'POST',
    }), params())
    expect(response.status).toBe(200)
    const body = await response.json() as { archived: number; scanned: number }
    expect(body.scanned).toBe(1)
    expect(body.archived).toBe(1)

    agentAccess.requireAgentWriteAccess.mockResolvedValue(false)
    const forbidden = await applyRules(request('/api/agents/agent-1/personal/inbox/rules/apply', {
      method: 'POST',
    }), params())
    expect(forbidden.status).toBe(403)
  })
})
