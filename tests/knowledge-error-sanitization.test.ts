import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  listKnowledge: vi.fn(),
  createKnowledge: vi.fn(),
  loggerError: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/knowledge', () => ({
  listKnowledge: mocks.listKnowledge,
  createKnowledge: mocks.createKnowledge,
  requireAgentAccess: vi.fn(),
}))
vi.mock('@/lib/agent-access', () => ({ requireAgentAccess: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/logger', () => ({ logger: { error: mocks.loggerError } }))

import { GET, POST } from '@/app/api/knowledge/route'

const jsonRequest = (method: string, body?: unknown) =>
  new NextRequest('http://localhost/api/knowledge', {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })

describe('knowledge route hardening', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.listKnowledge.mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 20 })
  })

  it('does not expose internal errors on list failures', async () => {
    mocks.listKnowledge.mockRejectedValue(new Error('SQLITE_DB_PATH_SECRET leaked'))
    const res = await GET(jsonRequest('GET'))
    expect(res.status).toBe(500)
    const body = await res.json()
    expect(body.error).toBe('获取知识库列表失败')
    expect(body.detail).toBeUndefined()
    expect(JSON.stringify(body)).not.toContain('SQLITE_DB_PATH_SECRET')
    expect(mocks.loggerError).toHaveBeenCalled()
  })

  it('validates knowledge creation field bounds before writing', async () => {
    expect((await POST(jsonRequest('POST', { title: 'x'.repeat(201), content: 'ok' }))).status).toBe(400)
    expect((await POST(jsonRequest('POST', { title: 'ok', content: 'x'.repeat(200_001) }))).status).toBe(400)
    expect((await POST(jsonRequest('POST', { title: 'ok', content: 'ok', description: 123 }))).status).toBe(400)
    expect(mocks.createKnowledge).not.toHaveBeenCalled()
  })
})
