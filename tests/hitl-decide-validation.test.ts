import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  readJsonBody: vi.fn(),
  getSnapshot: vi.fn(),
  handleDecision: vi.fn(),
  allowAllForSession: vi.fn(),
  conversationFindUnique: vi.fn(),
  checkpointDeleteMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/json-body', () => ({ readJsonBody: mocks.readJsonBody }))
vi.mock('@/lib/hitl-manager', () => ({
  getHITLManager: vi.fn(() => ({
    getSnapshot: mocks.getSnapshot,
    handleDecision: mocks.handleDecision,
    allowAllForSession: mocks.allowAllForSession,
  })),
}))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findUnique: mocks.conversationFindUnique },
    streamCheckpoint: { deleteMany: mocks.checkpointDeleteMany },
  },
}))

import { POST as decide } from '@/app/api/hitl/decide/route'

function request(body: unknown) {
  return new NextRequest('http://localhost/api/hitl/decide', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('HITL decision input validation', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getSnapshot.mockResolvedValue({ id: 'snap-1', conversationId: 'conv-1', agentId: 'agent-1' })
    mocks.conversationFindUnique.mockResolvedValue({ createdBy: 'u1' })
    mocks.handleDecision.mockResolvedValue({ id: 'snap-1', status: 'approved', decidedAt: '2027-01-01T00:00:00.000Z' })
    mocks.checkpointDeleteMany.mockResolvedValue({ count: 0 })
  })

  it('rejects non-string snapshotId, invalid modifiedArgs and truthy non-boolean allowAllForSession', async () => {
    mocks.readJsonBody.mockResolvedValue({ ok: true, body: { snapshotId: 123, decision: 'approved' } })
    expect((await decide(request({}))).status).toBe(400)

    mocks.readJsonBody.mockResolvedValue({
      ok: true, body: { snapshotId: 'snap-1', decision: 'approved', modifiedArgs: ['bad'] },
    })
    expect((await decide(request({}))).status).toBe(400)

    mocks.readJsonBody.mockResolvedValue({
      ok: true, body: { snapshotId: 'snap-1', decision: 'approved', allowAllForSession: 'yes' },
    })
    expect((await decide(request({}))).status).toBe(400)
    expect(mocks.allowAllForSession).not.toHaveBeenCalled()
  })

  it('grants session-wide allowance only on explicit boolean true approval', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true, body: { snapshotId: 'snap-1', decision: 'approved', allowAllForSession: true },
    })
    const res = await decide(request({}))
    expect(res.status).toBe(200)
    expect(mocks.allowAllForSession).toHaveBeenCalledWith('conv-1')
  })

  it('rejects oversized modifiedArgs', async () => {
    mocks.readJsonBody.mockResolvedValue({
      ok: true,
      body: {
        snapshotId: 'snap-1',
        decision: 'approved',
        modifiedArgs: { payload: 'x'.repeat(40_000) },
      },
    })
    const res = await decide(request({}))
    expect(res.status).toBe(400)
    expect(mocks.handleDecision).not.toHaveBeenCalled()
  })
})
