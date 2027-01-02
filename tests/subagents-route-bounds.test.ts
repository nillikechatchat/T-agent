import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  requireAgentAccess: vi.fn(),
  createSubagent: vi.fn(),
  executeSubagentTask: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: mocks.requireAgentAccess }))
vi.mock('@/lib/subagent', () => ({
  createSubagent: mocks.createSubagent,
  executeSubagentTask: mocks.executeSubagentTask,
}))
vi.mock('@/lib/db', () => ({ db: { subagentTask: { findMany: vi.fn() } } }))
vi.mock('@/lib/logger', () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}))

import { POST } from '@/app/api/subagents/route'

function request(body: unknown) {
  return new NextRequest('http://localhost/api/subagents', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('subagents route input bounds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    mocks.requireAgentAccess.mockResolvedValue(true)
    mocks.createSubagent.mockResolvedValue({ agentId: 'child-1', taskId: 'task-1' })
    mocks.executeSubagentTask.mockResolvedValue({ ok: true })
  })

  it('rejects oversized task text', async () => {
    const res = await POST(request({ parentAgentId: 'agent-1', subagentType: 'assistant', task: 'x'.repeat(20_001) }))
    expect(res.status).toBe(400)
    expect(mocks.createSubagent).not.toHaveBeenCalled()
  })

  it('rejects non-string identifiers and types', async () => {
    expect((await POST(request({ parentAgentId: 123, subagentType: 'assistant', task: 'ok' }))).status).toBe(400)
    expect((await POST(request({ parentAgentId: 'agent-1', subagentType: { a: 1 }, task: 'ok' }))).status).toBe(400)
    expect((await POST(request({ parentAgentId: 'agent-1', subagentType: 'assistant', task: { a: 1 } }))).status).toBe(400)
    expect(mocks.createSubagent).not.toHaveBeenCalled()
  })
})
