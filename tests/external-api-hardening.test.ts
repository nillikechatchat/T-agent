import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  authorizeA2ARequest: vi.fn(),
  handleTaskSend: vi.fn(),
  requireSession: vi.fn(),
  getDefaultToolGuard: vi.fn(),
  check: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/a2a/auth', () => ({ authorizeA2ARequest: mocks.authorizeA2ARequest }))
vi.mock('@/lib/a2a/server', () => ({
  createA2AServer: () => ({ handleTaskSend: mocks.handleTaskSend }),
}))
vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/tool-guard', () => ({ getDefaultToolGuard: mocks.getDefaultToolGuard }))
vi.mock('@/lib/logger', () => ({
  logger: { error: mocks.loggerError },
  createNamedLogger: () => ({ error: mocks.loggerError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}))

import { POST as a2aPost } from '@/app/api/a2a/tasks/route'
import { POST as guardPost } from '@/app/api/tool-guard/check/route'

const jsonRequest = (url: string, body: string) =>
  new NextRequest(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  })

describe('external and tool-guard API hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.authorizeA2ARequest.mockResolvedValue({ ok: true, config: { enabled: true } })
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.getDefaultToolGuard.mockResolvedValue({ check: mocks.check })
    mocks.check.mockResolvedValue({ allowed: true })
  })

  it('A2A rejects malformed JSON without exposing internal errors', async () => {
    const res = await a2aPost(jsonRequest('http://localhost/api/a2a/tasks', 'not-json'))
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe(-32600)
    expect(mocks.handleTaskSend).not.toHaveBeenCalled()
  })

  it('A2A sanitizes 500 errors and logs details server-side', async () => {
    mocks.handleTaskSend.mockRejectedValue(new Error('SECRET_TOKEN leaked'))
    const res = await a2aPost(jsonRequest('http://localhost/api/a2a/tasks', '{"id":"t1","text":"hi"}'))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error.message).toBe('任务处理失败，请稍后重试')
    expect(JSON.stringify(body)).not.toContain('SECRET_TOKEN')
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it('tool-guard check validates toolName and args types', async () => {
    const badName = await guardPost(jsonRequest('http://localhost/api/tool-guard/check', '{"toolName":123}'))
    expect(badName.status).toBe(400)
    const badArgs = await guardPost(jsonRequest('http://localhost/api/tool-guard/check', '{"toolName":"read","args":[]}'))
    expect(badArgs.status).toBe(400)
    expect(mocks.check).not.toHaveBeenCalled()
  })

  it('tool-guard check sanitizes 500 errors', async () => {
    mocks.check.mockRejectedValue(new Error('internal-policy-secret'))
    const res = await guardPost(jsonRequest('http://localhost/api/tool-guard/check', '{"toolName":"read"}'))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('工具守卫检查失败')
    expect(JSON.stringify(body)).not.toContain('internal-policy-secret')
    expect(mocks.loggerError).toHaveBeenCalled()
  })
})
