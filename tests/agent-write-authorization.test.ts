import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentWriteAccess: vi.fn(),
  requireAgentAccess: vi.fn(),
  enforceUsageQuota: vi.fn(),
  agentFindUnique: vi.fn(),
  assignSkillToAgent: vi.fn(),
  unassignSkillFromAgent: vi.fn(),
  getAgentSkills: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({
  requireAgentWriteAccess: mocks.requireAgentWriteAccess,
  requireAgentAccess: mocks.requireAgentAccess,
}))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/db', () => ({ db: { agent: { findUnique: mocks.agentFindUnique } } }))
vi.mock('@/lib/skills', () => ({
  assignSkillToAgent: mocks.assignSkillToAgent,
  unassignSkillFromAgent: mocks.unassignSkillFromAgent,
  getAgentSkills: mocks.getAgentSkills,
}))

import { POST as assignSkills, DELETE as unassignSkills } from '@/app/api/agents/[id]/skills/route'
import { POST as applyOptimization } from '@/app/api/optimization/apply/route'

const context = { params: Promise.resolve({ id: 'a1' }) }

describe('agent write authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.requireAgentWriteAccess.mockResolvedValue(false)
    mocks.requireAgentAccess.mockResolvedValue(false)
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.agentFindUnique.mockResolvedValue({ id: 'a1', model: 'default', systemPrompt: '' })
  })

  it('rejects unauthorized skill assignment and removal', async () => {
    const post = new NextRequest('http://localhost/api/agents/a1/skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ skillId: 's1' }),
    })
    const del = new NextRequest('http://localhost/api/agents/a1/skills?skillId=s1', { method: 'DELETE' })
    expect((await assignSkills(post, context)).status).toBe(403)
    expect((await unassignSkills(del, context)).status).toBe(403)
    expect(mocks.assignSkillToAgent).not.toHaveBeenCalled()
    expect(mocks.unassignSkillFromAgent).not.toHaveBeenCalled()
  })

  it('rejects unauthorized optimization apply', async () => {
    const req = new NextRequest('http://localhost/api/optimization/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agentId: 'a1', directions: ['personality'] }),
    })
    expect((await applyOptimization(req)).status).toBe(403)
  })

  it('returns 400 for malformed skill assignment bodies', async () => {
    const req = new NextRequest('http://localhost/api/agents/a1/skills', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    })
    expect((await assignSkills(req, context)).status).toBe(400)
  })
})
