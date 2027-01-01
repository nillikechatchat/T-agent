import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  checkUsageQuota: vi.fn(),
  executeScheduledTask: vi.fn(),
  taskFindUnique: vi.fn(),
  requireAgentAccess: vi.fn(),
  rateLimit: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({
  requireSession: mocks.requireSession,
}))

vi.mock('@/lib/usage-quota', () => ({
  checkUsageQuota: mocks.checkUsageQuota,
}))

vi.mock('@/lib/scheduler', () => ({
  executeScheduledTask: mocks.executeScheduledTask,
}))

vi.mock('@/lib/db', () => ({
  db: {
    task: { findUnique: mocks.taskFindUnique },
  },
}))

vi.mock('@/lib/agent-access', () => ({
  requireAgentAccess: mocks.requireAgentAccess,
}))

vi.mock('@/lib/rate-limit', () => ({
  rateLimit: mocks.rateLimit,
}))

import { POST } from '@/app/api/tasks/[id]/run/route'

const session = { ok: true, userId: 'u1', role: 'user', username: 'alice' }
const quotaStatus = {
  enabled: true,
  unlimited: false,
  tokensUsed: 100,
  tokensLimit: 100,
  costUsed: 0,
  costLimit: 0,
  resetAt: '2027-01-02T16:00:00.000Z',
}

describe('POST /api/tasks/[id]/run quota gate', () => {
  beforeEach(() => {
    mocks.requireSession.mockReset().mockResolvedValue(session)
    mocks.checkUsageQuota.mockReset()
    mocks.executeScheduledTask.mockReset()
    mocks.taskFindUnique.mockReset().mockResolvedValue({
      id: 'task-1',
      agentId: 'agent-1',
      createdBy: 'u1',
    })
    mocks.requireAgentAccess.mockReset().mockResolvedValue(true)
    mocks.rateLimit.mockReset().mockResolvedValue(null)
  })

  it('额度耗尽时返回 429 且不执行任务', async () => {
    mocks.checkUsageQuota.mockResolvedValue({
      ok: false,
      status: quotaStatus,
      message: '今日 token 用量已达上限（100/100）',
    })
    const req = new NextRequest('http://localhost/api/tasks/task-1/run', { method: 'POST' })
    const res = await POST(req, { params: Promise.resolve({ id: 'task-1' }) })
    expect(res.status).toBe(429)
    const body = await res.json()
    expect(body).toMatchObject({
      code: 'USAGE_QUOTA_EXCEEDED',
      exceeded: true,
      quota: quotaStatus,
    })
    expect(body.error).toContain('token 用量已达上限')
    expect(mocks.executeScheduledTask).not.toHaveBeenCalled()
  })

  it('额度充足时正常执行任务', async () => {
    mocks.checkUsageQuota.mockResolvedValue({ ok: true, status: quotaStatus })
    mocks.executeScheduledTask.mockResolvedValue({ success: true, reply: 'done' })
    const req = new NextRequest('http://localhost/api/tasks/task-1/run', { method: 'POST' })
    const res = await POST(req, { params: Promise.resolve({ id: 'task-1' }) })
    expect(res.status).toBe(200)
    expect(mocks.executeScheduledTask).toHaveBeenCalledWith('task-1')
  })
})
