import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentAccess: vi.fn(),
  rateLimit: vi.fn(),
  enforceUsageQuota: vi.fn(),
  executeScheduledTask: vi.fn(),
  taskFindUnique: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/scheduler', () => ({ executeScheduledTask: mocks.executeScheduledTask }))
vi.mock('@/lib/db', () => ({
  db: { task: { findUnique: mocks.taskFindUnique } },
}))

import { POST } from '@/app/api/tasks/[id]/run/route'

const request = () => new NextRequest('http://localhost/api/tasks/t1/run', { method: 'POST' })
const context = { params: Promise.resolve({ id: 't1' }) }

describe('manual task run authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.rateLimit.mockResolvedValue(null)
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.executeScheduledTask.mockResolvedValue({ success: true, reply: 'ok' })
    mocks.taskFindUnique.mockResolvedValue({ id: 't1', agentId: 'a1', createdBy: 'u1' })
  })

  it('rejects running another user task even when the agent is accessible', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u2', role: 'user' })
    const res = await POST(request(), context)
    expect(res.status).toBe(403)
    expect(mocks.requireAgentAccess).not.toHaveBeenCalled()
    expect(mocks.executeScheduledTask).not.toHaveBeenCalled()
  })

  it('rejects viewer role before executing a task', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'viewer' })
    const res = await POST(request(), context)
    expect(res.status).toBe(403)
    expect(mocks.executeScheduledTask).not.toHaveBeenCalled()
  })

  it('allows the task owner when the agent is accessible', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    const res = await POST(request(), context)
    expect(res.status).toBe(200)
    expect(mocks.executeScheduledTask).toHaveBeenCalledWith('t1')
  })
})
