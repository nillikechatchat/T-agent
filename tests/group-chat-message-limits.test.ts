import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  rateLimit: vi.fn(),
  enforceUsageQuota: vi.fn(),
  findUnique: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/db', () => ({ db: { groupConversation: { findUnique: mocks.findUnique } } }))

import { POST } from '@/app/api/group-chat/[id]/messages/route'

const context = { params: Promise.resolve({ id: 'g1' }) }
const request = (content: string) => new NextRequest('http://localhost/api/group-chat/g1/messages', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ content }),
})

describe('group chat message resource limits', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'u1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
  })

  it('enforces rate limit before loading conversation', async () => {
    mocks.rateLimit.mockResolvedValue(NextResponse.json({ error: '请求过于频繁' }, { status: 429 }))
    const res = await POST(request('hello'), context)
    expect(res.status).toBe(429)
    expect(mocks.findUnique).not.toHaveBeenCalled()
  })

  it('rejects oversized message content before database writes', async () => {
    const res = await POST(request('x'.repeat(20_001)), context)
    expect(res.status).toBe(400)
    expect(mocks.findUnique).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON bodies with 400 instead of 500', async () => {
    const malformed = new NextRequest('http://localhost/api/group-chat/g1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json',
    })
    const arrayBody = new NextRequest('http://localhost/api/group-chat/g1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '[]',
    })
    expect((await POST(malformed, context)).status).toBe(400)
    expect((await POST(arrayBody, context)).status).toBe(400)
    expect(mocks.findUnique).not.toHaveBeenCalled()
  })
})
