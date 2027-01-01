import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  rateLimit: vi.fn(),
  requireAgentAccess: vi.fn(),
  enforceUsageQuota: vi.fn(),
  createTaskLoop: vi.fn(),
  startTaskLoop: vi.fn(),
  taskLoopFindUnique: vi.fn(),
  canAccessTaskLoop: vi.fn(),
  abortTaskLoop: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/task-loop', () => ({
  createTaskLoop: mocks.createTaskLoop,
  startTaskLoop: mocks.startTaskLoop,
  canAccessTaskLoop: mocks.canAccessTaskLoop,
  abortTaskLoop: mocks.abortTaskLoop,
}))
vi.mock('@/lib/db', () => ({ db: { taskLoop: { findUnique: mocks.taskLoopFindUnique } } }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { POST as createLoop } from '@/app/api/task-loops/route'
import { POST as abortLoop } from '@/app/api/task-loops/[id]/abort/route'

const jsonRequest = (url: string, body: unknown) =>
  new NextRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

describe('task loop route hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.createTaskLoop.mockResolvedValue('loop-1')
    mocks.startTaskLoop.mockResolvedValue(undefined)
    mocks.canAccessTaskLoop.mockResolvedValue(true)
  })

  it('rate limits task loop creation before writing', async () => {
    const limited = NextResponse.json({ error: '请求过于频繁' }, { status: 429 })
    mocks.rateLimit.mockResolvedValue(limited)
    const res = await createLoop(jsonRequest('http://localhost/api/task-loops', { agentId: 'a1', initialInput: 'do work' }))
    expect(res.status).toBe(429)
    expect(mocks.createTaskLoop).not.toHaveBeenCalled()
  })

  it('rejects oversized initial input and invalid maxTurns', async () => {
    expect((await createLoop(jsonRequest('http://localhost/api/task-loops', {
      agentId: 'a1',
      initialInput: 'x'.repeat(20_001),
    }))).status).toBe(400)
    expect((await createLoop(jsonRequest('http://localhost/api/task-loops', {
      agentId: 'a1',
      initialInput: 'do work',
      maxTurns: 'abc',
    }))).status).toBe(400)
    expect(mocks.createTaskLoop).not.toHaveBeenCalled()
  })

  it('sanitizes abort failures', async () => {
    mocks.taskLoopFindUnique.mockResolvedValue({ id: 'loop-1', status: 'running', createdBy: 'u1' })
    mocks.abortTaskLoop.mockRejectedValue(new Error('REDIS_SECRET leaked'))
    const context = { params: Promise.resolve({ id: 'loop-1' }) }
    const res = await abortLoop(jsonRequest('http://localhost/api/task-loops/loop-1/abort', {}), context)
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('中止任务循环失败')
    expect(JSON.stringify(body)).not.toContain('REDIS_SECRET')
    expect(mocks.loggerError).toHaveBeenCalled()
  })
})
