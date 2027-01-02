import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  enforceUsageQuota: vi.fn(),
  findUnique: vi.fn(),
  messageCreate: vi.fn(),
  messageFindMany: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findUnique: mocks.findUnique },
    message: { create: mocks.messageCreate, findMany: mocks.messageFindMany },
  },
}))

import { POST } from '@/app/api/conversations/[id]/messages/route'
import { CHAT_MESSAGE_TOO_LONG_MESSAGE, MAX_CHAT_MESSAGE_LENGTH } from '@/lib/chat-limits'

const context = { params: Promise.resolve({ id: 'conv-1' }) }

function request(body: unknown): Request {
  return new Request('http://localhost/api/conversations/conv-1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('non-streaming conversation message bounds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.findUnique.mockResolvedValue({ id: 'conv-1', createdBy: 'user-1', agentId: 'agent-1', agent: { systemPrompt: '', model: '', temperature: 0.7 } })
  })

  it('rejects oversized content before touching quota or database', async () => {
    const response = await POST(request({ content: 'x'.repeat(MAX_CHAT_MESSAGE_LENGTH + 1) }) as any, context)
    expect(response.status).toBe(400)
    expect(await response.json()).toEqual({ error: CHAT_MESSAGE_TOO_LONG_MESSAGE })
    expect(mocks.enforceUsageQuota).not.toHaveBeenCalled()
    expect(mocks.messageCreate).not.toHaveBeenCalled()
  })

  it('rejects non-string and blank content', async () => {
    expect((await POST(request({ content: 123 }) as any, context)).status).toBe(400)
    expect((await POST(request({ content: '   ' }) as any, context)).status).toBe(400)
    expect(mocks.messageCreate).not.toHaveBeenCalled()
  })
})
