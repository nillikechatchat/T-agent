import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  rateLimit: vi.fn(),
  enforceUsageQuota: vi.fn(),
  findUniqueConversation: vi.fn(),
  createNamedLogger: vi.fn(() => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() })),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/db', () => ({ db: { conversation: { findUnique: mocks.findUniqueConversation } } }))
vi.mock('@/lib/logger', () => ({ createNamedLogger: mocks.createNamedLogger }))

import { POST } from '@/app/api/conversations/[id]/messages/stream/route'

describe('chat stream error sanitization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.findUniqueConversation.mockRejectedValue(new Error('DATABASE_URL=postgres://user:secret@host leaked'))
  })

  it('does not leak internal database errors in the SSE stream', async () => {
    const res = await POST(new NextRequest('http://localhost/api/conversations/c1/messages/stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: 'hello' }),
    }), { params: Promise.resolve({ id: 'c1' }) })
    const text = await res.text()
    expect(text).toContain('对话处理异常，请稍后重试')
    expect(text).not.toContain('secret@host')
  })
})
