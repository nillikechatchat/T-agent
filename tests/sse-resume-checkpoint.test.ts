import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const mocks = vi.hoisted(() => ({
  requireSession: vi.fn(),
  rateLimit: vi.fn(),
  enforceUsageQuota: vi.fn(),
  findUniqueConversation: vi.fn(),
  findUniqueCheckpoint: vi.fn(),
  upsertCheckpoint: vi.fn(),
  deleteManyCheckpoint: vi.fn(),
  findManyMessage: vi.fn(),
  createMessage: vi.fn(),
  countMessage: vi.fn(),
  getHITLSnapshot: vi.fn(),
}))

vi.mock('@/lib/session-guard', () => ({ requireSession: mocks.requireSession }))
vi.mock('@/lib/rate-limit', () => ({ rateLimit: mocks.rateLimit }))
vi.mock('@/lib/quota-response', () => ({ enforceUsageQuota: mocks.enforceUsageQuota }))
vi.mock('@/lib/logger', () => ({
  createNamedLogger: () => ({ error: vi.fn(), warn: vi.fn(), info: vi.fn() }),
}))
vi.mock('@/lib/db', () => ({
  db: {
    conversation: { findUnique: mocks.findUniqueConversation },
    streamCheckpoint: {
      findUnique: mocks.findUniqueCheckpoint,
      upsert: mocks.upsertCheckpoint,
      deleteMany: mocks.deleteManyCheckpoint,
    },
    message: { findMany: mocks.findManyMessage, create: mocks.createMessage, count: mocks.countMessage },
  },
}))
vi.mock('@/lib/hitl-manager', () => ({
  getHITLManager: () => ({ getSnapshot: mocks.getHITLSnapshot }),
}))
vi.mock('@/lib/hermes', () => ({
  hermesChatStream: vi.fn(async function* () {
    yield { type: 'done' }
  }),
  HERMES_SYSTEM_PROMPT: '',
}))
vi.mock('@/lib/models', () => ({
  getModelPricing: vi.fn(async () => null),
  calculateCost: vi.fn(() => 0),
}))
vi.mock('@/lib/llm', () => ({ resolveModel: vi.fn(async () => 'model-1') }))
vi.mock('@/lib/metrics', () => ({ recordLlmCall: vi.fn() }))
vi.mock('@/lib/memory-growth', () => ({ assessConversationComplexity: vi.fn(async () => ({ level: 'simple' })) }))
vi.mock('@/lib/trace-context', () => ({
  createTraceContext: () => ({ traceId: 'trace-1' }),
  injectTraceHeaders: () => ({}),
  withTraceContext: (_ctx: unknown, fn: () => Promise<unknown>) => fn(),
}))

import { POST } from '@/app/api/conversations/[id]/messages/stream/route'

const context = { params: Promise.resolve({ id: 'conv-1' }) }

function request(body: unknown) {
  return new NextRequest('http://localhost/api/conversations/conv-1/messages/stream', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('sse resume checkpoint behavior', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireSession.mockResolvedValue({ ok: true, userId: 'user-1', role: 'user' })
    mocks.rateLimit.mockResolvedValue(null)
    mocks.enforceUsageQuota.mockResolvedValue({ ok: true })
    mocks.findUniqueConversation.mockResolvedValue({
      id: 'conv-1', createdBy: 'user-1', agentId: 'agent-1',
      agent: { id: 'agent-1', systemPrompt: 'sys', model: 'm', temperature: 0.7 },
    })
    mocks.findManyMessage.mockResolvedValue([])
    mocks.createMessage.mockResolvedValue({ id: 'msg-1', role: 'user', content: '继续' })
    mocks.countMessage.mockResolvedValue(0)
    mocks.upsertCheckpoint.mockResolvedValue({})
    mocks.deleteManyCheckpoint.mockResolvedValue({ count: 0 })
  })

  it('rejects resume when HITL approval is still pending', async () => {
    mocks.findUniqueCheckpoint.mockResolvedValue({
      snapshot: JSON.stringify({ chatMessages: [], fullReply: '', fullThinking: '', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, hitlSnapshotId: 'snap-1' }),
    })
    mocks.getHITLSnapshot.mockResolvedValue({ id: 'snap-1', status: 'pending' })
    const res = await POST(request({ resume: true }), context)
    const text = await res.text()
    expect(text).toContain('工具调用仍在等待审批')
    expect(mocks.deleteManyCheckpoint).not.toHaveBeenCalled()
  })

  it('rejects resume and clears checkpoint when approval was rejected', async () => {
    mocks.findUniqueCheckpoint.mockResolvedValue({
      snapshot: JSON.stringify({ chatMessages: [], fullReply: '', fullThinking: '', usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0 }, hitlSnapshotId: 'snap-1' }),
    })
    mocks.getHITLSnapshot.mockResolvedValue({ id: 'snap-1', status: 'rejected' })
    const res = await POST(request({ resume: true }), context)
    const text = await res.text()
    expect(text).toContain('审批已拒绝、过期或取消')
    expect(mocks.deleteManyCheckpoint).toHaveBeenCalledWith({
      where: { agentId: 'agent-1', conversationId: 'conv-1' },
    })
  })

  it('treats "继续" as a resume request without persisting a duplicate user message', async () => {
    mocks.findUniqueCheckpoint.mockResolvedValue(null)
    const res = await POST(request({ content: '继续' }), context)
    const text = await res.text()
    const userWrites = mocks.createMessage.mock.calls.filter(
      (call) => call[0]?.data?.role === 'user',
    )
    expect(userWrites).toHaveLength(0)
    expect(text.length).toBeGreaterThan(0)
  })
})
