import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentAccess: vi.fn(),
  registerIntention: vi.fn(),
  cancelIntention: vi.fn(),
  fireIntention: vi.fn(),
  findUnique: vi.fn(),
  findMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/prospective-memory', () => ({
  registerIntention: mocks.registerIntention,
  cancelIntention: mocks.cancelIntention,
  fireIntention: mocks.fireIntention,
}))
vi.mock('@/lib/db', () => ({
  db: {
    prospectiveMemory: { findUnique: mocks.findUnique, findMany: mocks.findMany },
  },
}))

import { POST, PATCH } from '@/app/api/prospective-memories/route'

const request = (method: string, body: unknown) => new NextRequest('http://localhost/api/prospective-memories', {
  method,
  body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json' },
})

describe('prospective memories route validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.registerIntention.mockResolvedValue({ id: 'pm-1' })
    mocks.fireIntention.mockResolvedValue({ success: true })
    mocks.findUnique.mockResolvedValue({ id: 'pm-1', createdBy: 'u1', agentId: 'a1' })
  })

  it('rejects malformed intention payloads', async () => {
    expect((await POST(request('POST', { agentId: 123, intention: 'x' }))).status).toBe(400)
    expect((await POST(request('POST', { agentId: 'a1', intention: 123 }))).status).toBe(400)
    expect((await POST(request('POST', {
      agentId: 'a1', intention: 'x', triggerType: 'event',
    }))).status).toBe(400)
    expect((await POST(request('POST', {
      agentId: 'a1', intention: 'x', triggerAt: 'not-a-date',
    }))).status).toBe(400)
    expect((await POST(request('POST', {
      agentId: 'a1', intention: 'x', source: { bad: true },
    }))).status).toBe(400)
    expect(mocks.registerIntention).not.toHaveBeenCalled()
  })

  it('normalizes valid intention payloads', async () => {
    const triggerAt = '2027-01-02T00:00:00.000Z'
    const res = await POST(request('POST', {
      agentId: ' a1 ', intention: ' 提醒我 ', triggerAt,
    }))
    expect(res.status).toBe(201)
    expect(mocks.registerIntention).toHaveBeenCalledWith(expect.objectContaining({
      agentId: 'a1',
      intention: '提醒我',
      triggerType: 'time',
      triggerAt: new Date(triggerAt),
      source: 'manual',
      createdBy: 'u1',
    }))
  })

  it('validates PATCH id and action', async () => {
    expect((await PATCH(request('PATCH', { id: 123, action: 'cancel' }))).status).toBe(400)
    expect((await PATCH(request('PATCH', { id: 'pm-1', action: 'fire' }))).status).toBe(200)
    expect(mocks.fireIntention).toHaveBeenCalledWith('pm-1', { respectQuietHours: false })
  })
})
