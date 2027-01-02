import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  skillFindUnique: vi.fn(),
  agentSkillDeleteMany: vi.fn(),
  agentSkillCreateMany: vi.fn(),
  agentSkillFindMany: vi.fn(),
  agentFindMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/db', () => ({
  db: {
    skill: { findUnique: mocks.skillFindUnique },
    agentSkill: {
      deleteMany: mocks.agentSkillDeleteMany,
      createMany: mocks.agentSkillCreateMany,
      findMany: mocks.agentSkillFindMany,
    },
    agent: { findMany: mocks.agentFindMany },
  },
}))

import { GET, PUT } from '@/app/api/skills/[id]/agents/route'

const context = { params: Promise.resolve({ id: 's1' }) }

describe('skill agent assignment authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.skillFindUnique.mockResolvedValue({ id: 's1' })
    mocks.agentSkillFindMany.mockResolvedValue([])
    mocks.agentFindMany.mockResolvedValue([])
  })

  it('blocks anonymous and non-admin access', async () => {
    mocks.requireSession.mockResolvedValue({ ok: false, response: new Response('', { status: 401 }) })
    expect((await GET(new NextRequest('http://localhost/api/skills/s1/agents'), context)).status).toBe(401)
    const put = new NextRequest('http://localhost/api/skills/s1/agents', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentIds: ['a1'] }),
    })
    expect((await PUT(put, context)).status).toBe(401)

    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    expect((await GET(new NextRequest('http://localhost/api/skills/s1/agents'), context)).status).toBe(403)
    expect((await PUT(put, context)).status).toBe(403)
    expect(mocks.agentSkillDeleteMany).not.toHaveBeenCalled()
  })

  it('validates agentIds for admins', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'admin-1', role: 'admin' })
    const bad = new NextRequest('http://localhost/api/skills/s1/agents', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentIds: 'not-an-array' }),
    })
    expect((await PUT(bad, context)).status).toBe(400)
    expect(mocks.agentSkillDeleteMany).not.toHaveBeenCalled()
  })
})
