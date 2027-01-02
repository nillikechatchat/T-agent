import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  enforceUsageQuota: vi.fn(),
  conversationFindUnique: vi.fn(),
  messageFindUnique: vi.fn(),
  messageFindMany: vi.fn(),
  messageUpdate: vi.fn(),
  messageDeleteMany: vi.fn(),
  transaction: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/logger', () => ({ createNamedLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }) }))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findUnique: mocks.conversationFindUnique },
    message: {
      findUnique: mocks.messageFindUnique,
      findMany: mocks.messageFindMany,
      update: mocks.messageUpdate,
      deleteMany: mocks.messageDeleteMany,
    },
    $transaction: mocks.transaction,
  },
}))

import { PATCH } from '@/app/api/conversations/[id]/messages/[messageId]/route'

const params = (id = 'conv-1', messageId = 'msg-1') => ({
  params: Promise.resolve({ id, messageId }),
})

function patchRequest(body: unknown) {
  return new NextRequest('http://localhost/api/conversations/conv-1/messages/msg-1', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('message edit route', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.conversationFindUnique.mockResolvedValue({ id: 'conv-1', createdBy: 'user-1' })
    mocks.conversationFindUnique.mockResolvedValue({
      id: 'conv-1', agentId: 'agent-1', createdBy: 'user-1',
    })
    mocks.messageFindUnique.mockResolvedValue({
      id: 'msg-1', conversationId: 'conv-1', role: 'user', createdAt: new Date('2027-01-01T00:00:00Z'),
    })
    mocks.messageUpdate.mockResolvedValue({ id: 'msg-1', content: 'new' })
    mocks.messageDeleteMany.mockResolvedValue({ count: 2 })
    mocks.messageFindMany.mockResolvedValue([
      { id: 'msg-0', createdAt: new Date('2026-12-31T00:00:00Z') },
      { id: 'msg-1', createdAt: new Date('2027-01-01T00:00:00Z') },
      { id: 'msg-2', createdAt: new Date('2027-01-01T00:00:01Z') },
      { id: 'msg-3', createdAt: new Date('2027-01-01T00:00:02Z') },
    ])
    mocks.messageUpdate.mockResolvedValue({ id: 'msg-1', content: '新内容' })
    mocks.transaction.mockImplementation(async (callback) => callback({
      message: {
        findUnique: mocks.messageFindUnique,
        findMany: mocks.messageFindMany,
        deleteMany: mocks.messageDeleteMany,
        update: mocks.messageUpdate,
      },
    }))
  })

  it('rejects empty content', async () => {
    const res = await PATCH(patchRequest({ content: '   ' }), params())
    expect(res.status).toBe(400)
  })

  it('rejects editing other users conversations', async () => {
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-2', role: 'user' })
    const res = await PATCH(patchRequest({ content: 'hi' }), params())
    expect(res.status).toBe(403)
  })

  it('rejects editing assistant messages', async () => {
    mocks.messageFindUnique.mockResolvedValue({
      id: 'msg-1', conversationId: 'conv-1', role: 'assistant', createdAt: new Date(),
    })
    const res = await PATCH(patchRequest({ content: 'hi' }), params())
    expect(res.status).toBe(400)
  })

  it('updates the message and removes following replies', async () => {
    const res = await PATCH(patchRequest({ content: '新内容' }), params())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.ok).toBe(true)
    expect(body.removedAfter).toBe(2)
    expect(mocks.messageDeleteMany).toHaveBeenCalledWith({
      where: {
        conversationId: 'conv-1',
        createdAt: { gt: new Date('2027-01-01T00:00:00Z') },
      },
    })
    expect(mocks.transaction).toHaveBeenCalledTimes(1)
  })
})
